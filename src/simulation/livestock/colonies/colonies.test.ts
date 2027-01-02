import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../../create-simulation.js';
import type { Colony, Fish, SimulationState } from '../../state.js';
import { ZERO_TOXINS } from '../toxins.js';
import type { Cause } from '../../core/causes.js';
import type { Effect } from '../../core/effects.js';
import { addOrganics, NO_ORGANICS, portion, type Organics } from '../../core/organics.js';
import { calciteSaturation } from '../../core/carbonate.js';
import { getGhMass, getKhMass } from '../../resources/helpers.js';
import { hourlyDraw } from '../../core/kinetics.js';
import { createRng } from '../../core/rng.js';
import { sum } from '../../core/sum.js';
import { runHour, tick } from '../../tick.js';
import { bloomCoverage } from '../../algae/index.js';
import { bloomAt } from '../../tests/blooms.js';
import { nonFinitePaths } from '../../../leaves.js';
import { LEAN, ofFood } from '../../tests/organics.js';
import { fishRecord, REFERENCE } from '../../tests/fish.js';
import { colonised } from '../../tests/stocking.js';
import { livestockHour } from '../../tests/livestock.js';
import { growthRate, hatchling, size, stepDeb } from '../../systems/deb.js';
import { structureOrganics } from '../../systems/reserve.js';
import { clearance, hunterOf, type Hunter } from '../../systems/predation.js';
import { animalTank, animalWater, waterStressors } from '../../systems/animal-health.js';
import { applyAction } from '../../actions/index.js';
import { filterFlow } from '../../equipment/filter.js';
import type { FilterType } from '../../tank/fittings.js';
import { colonyHabitat, colonyMass, colonyOrganics, habitatFill, headCount, joinColonies, meanAnimal, stockColony, wholeLoss } from './body.js';
import { FISH_SPECIES_DATA, readAnimal } from '../species.js';
import { fishHunter } from '../hunt.js';
import { toxinEdges } from '../tolerance.js';
import { gutCapacity } from '../../systems/digestion.js';
import { fishOrganics } from '../../systems/fish-body.js';
import { colonyGutCapacity, colonyPace, liveColonyHour, openColonyHour } from './hour.js';
import { closeColonies, openColonies, respondColonies } from './index.js';
import {
  ageingRate,
  animalLength,
  colonyClearance,
  COLONY_SPECIES,
  COLONY_SPECIES_DATA,
  colonyParams,
  colonyThermalPace,
  huntedColony,
  type ColonyFood,
} from './species.js';
import type { ColonySpecies } from '../../tank/species.js';
import { tankConditions } from '../../conditions.js';

const OPEN = { fill: 0, hunted: { grown: 0, young: 0 } };

function tank(colonies: Colony[], recipe: (draft: SimulationState) => void = () => {}): SimulationState {
  return produce(colonised(createSimulation({ tankCapacity: 80, substrate: { type: 'gravel' } }, 1)), (draft) => {
    draft.colonies = colonies;
    recipe(draft);
  });
}

function run(state: SimulationState, hours: number): SimulationState {
  let running = state;
  for (let hour = 0; hour < hours; hour++) running = tick(running);
  return running;
}

/** Grams of dead animals an hour left lying. */
const bodiesIn = (effects: readonly Effect[]): number =>
  sum(effects.flatMap((effect) => (effect.cause === 'colony-death' && effect.resource === 'carrion' ? [effect.delta.grams] : [])));

const heads = (state: SimulationState): number => headCount(state.colonies[0]);
const fed = (species: ColonySpecies, count: number): Colony => ({ ...stockColony(species, count), gut: ofFood(1e-4 * count) });

describe('a colony’s budget hour', () => {
  it('is its mean animal’s, counted once a head: twice the animals take, burn and leave twice as much', () => {
    const one = liveColonyHour(openColonyHour(fed('pest_snail', 10), REFERENCE, OPEN), 1);
    const two = liveColonyHour(openColonyHour(fed('pest_snail', 20), REFERENCE, OPEN), 1);
    expect(two.burned / one.burned).toBeCloseTo(2, 10);
    expect(two.room / one.room).toBeCloseTo(2, 10);
    expect(two.colony.budget.structure / one.colony.budget.structure).toBeCloseTo(2, 10);
    expect(two.feces.grams / one.feces.grams).toBeCloseTo(2, 10);
  });

  it('runs the fish’s kernel on that animal', () => {
    const colony = { ...stockColony('pest_snail', 7), gut: NO_ORGANICS };
    const p = colonyParams('pest_snail');
    const { fluxes } = liveColonyHour(openColonyHour(colony, REFERENCE, OPEN), 1);
    expect(fluxes).toEqual(stepDeb(meanAnimal(colony), p, { fromGut: 0, reserveYield: 0, ...REFERENCE, healing: 0 }).fluxes);
  });

  it('has room in its empty guts for what they hold full, and its guts hold less in water that slows it', () => {
    const colony = { ...stockColony('cherry_shrimp', 12), gut: NO_ORGANICS };
    const holds = (recipe?: (draft: SimulationState) => void, load = colony.load): number => {
      const state = tank([colony], recipe);
      return colonyGutCapacity({ ...colony, load }, state, tankConditions(state));
    };
    const { resources } = tank([colony]);
    expect(holds()).toBeCloseTo(liveColonyHour(openColonyHour(colony, { ...REFERENCE, ...colonyPace(colony, resources.temperature) }, OPEN), 1).room, 12);
    expect(holds((draft) => void (draft.resources.oxygen = 1))).toBeLessThan(holds());
    expect(holds(undefined, { ...ZERO_TOXINS, nitrite: 5 })).toBeLessThan(holds());
  });

  it('raises fewer young the fuller its habitat, and none in a full one, what they would have been left as waste', () => {
    const colony = fed('pest_snail', 50);
    const grown = [0, 50, 90, 100, 150].map((fill) => {
      const hour = liveColonyHour(openColonyHour(colony, REFERENCE, { ...OPEN, fill }), 1);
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
    const hour = liveColonyHour(openColonyHour(fed('nerite', 10), REFERENCE, OPEN), 1);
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
      draft.resources.carrion = portion(LEAN, 0.5);
      draft.equipment.substrate.organicReserve = portion(LEAN, 5);
      draft.equipment.filter.debris = portion(LEAN, 5);
    });
    const { livestock, transfers } = runHour(start);
    const [{ eaten }] = livestock.colonies;
    for (const food of Object.values(eaten)) expect(food.grams).toBeGreaterThan(0);

    const grazed = transfers.filter(({ cause }) => cause === 'grazing');
    expect(grazed.map(({ resource }) => resource).sort()).toEqual(['debris', 'mulm', 'waste']);
    for (const { resource, delta } of grazed) expect((delta as Organics).grams).toBeCloseTo(-eaten[resource as ColonyFood].grams, 12);
  });

  it('picks the filter’s debris off a sponge most, off an open filter some, and never out of a canister', () => {
    const picked = (type: FilterType): number => {
      const start = tank([stockColony('cherry_shrimp', 200)], (draft) => {
        draft.equipment.filter.type = type;
        draft.equipment.filter.debris = portion(LEAN, 5);
        draft.equipment.filter.enabled = false;
      });
      const { end, livestock: hour } = runHour(start);
      const { grams } = hour.colonies[0].eaten.debris;
      const { debris, septic } = end.equipment.filter;
      expect(debris.grams + septic.grams).toBeCloseTo(5 - grams, 12);
      return grams;
    };
    expect(picked('sponge')).toBeGreaterThan(picked('hob'));
    expect(picked('hob')).toBeGreaterThan(0);
    expect(picked('sump')).toBeGreaterThan(0);
    expect(picked('canister')).toBe(0);
  });

  it('frees the flow of a running sponge whose debris it grazes', () => {
    const flowing = (colonies: Colony[]): number => {
      const start = tank(colonies, (draft) => {
        draft.equipment.filter.type = 'sponge';
        draft.equipment.filter.debris = portion(LEAN, 5);
      });
      const { filter } = run(start, 72).equipment;
      expect(filter.enabled).toBe(true);
      return filterFlow(filter, start.tank.capacity);
    };
    expect(flowing([stockColony('cherry_shrimp', 200)])).toBeGreaterThan(flowing([]));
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
    const later = run(start, 15 * 24);
    expect(heads(later)).toBeLessThan(300);
    expect(total(later)).toBeGreaterThan(total(run(empty, 15 * 24)));

    let state = later;
    for (let day = 0; day < 120 && state.colonies.length > 0; day++) state = run(state, 24);
    expect(state.colonies).toHaveLength(0);
    expect(state.logs.filter((log) => log.event === 'colony-died')).toHaveLength(1);
  });

  it('thins by low condition alone, the bodies left lying, and is gone at 0', () => {
    const at = (condition: number): SimulationState =>
      tank([{ ...stockColony('pest_snail', 100), condition }], (draft) => void (draft.resources.kh = -100 * draft.resources.water));
    const thinned = runHour(at(30));
    const bodies = thinned.livestock.effects.find((effect) => effect.cause === 'colony-death');
    expect(heads(thinned.end)).toBeLessThan(100);
    expect(bodies).toMatchObject({ resource: 'carrion' });

    const dead = runHour(at(0.001));
    expect(dead.end.colonies).toHaveLength(0);
    expect(dead.livestock.colonies[0]).toMatchObject({ next: null, diedOf: 'ph' });
    expect(thinned.livestock.colonies[0].diedOf).toBeNull();
    expect(dead.end.resources.carrion.grams).toBeGreaterThan(0.99 * colonyOrganics(dead.livestock.colonies[0].colony).grams);
  });

  it('is told as its condition where the last of it is shed in an hour that does it no harm', () => {
    const last = tank([{ ...stockColony('pest_snail', 1), condition: 1 }]);
    const ready = openColonies(last, tankConditions(last), [], ZERO_TOXINS);
    const hours = respondColonies(ready, 1).colonies.map((colony) => ({ ...colony, food: NO_ORGANICS, carrion: NO_ORGANICS }));
    const surroundings = animalTank(last.resources, last, { flow: 0 });
    const ends = Array.from({ length: 1000 }, (_, seed) => closeColonies({ ...last, rng: createRng(seed) }, hours, surroundings).hours[0]);
    const died = ends.filter(({ next }) => next === null);
    expect(died.length).toBeGreaterThan(0);
    expect(new Set(died.map(({ diedOf }) => diedOf))).toEqual(new Set(['condition']));
  });

  it('is charged for the oxygen its hour breathes, not the hour’s opening', () => {
    const start = tank([stockColony('pest_snail', 2e5)], (draft) => void (draft.equipment.light.enabled = false));
    const { oxygen, afterUptake, livestock: hour } = runHour(start);
    expect(oxygen).toBeLessThan(start.resources.oxygen / 2);
    const charged = hour.colonies[0].vitality.breakdown.stressors.find(({ key }) => key === 'oxygen')!.amount;
    const { hardiness } = COLONY_SPECIES_DATA.pest_snail;
    const inWater = waterStressors(COLONY_SPECIES_DATA.pest_snail, hardiness, ZERO_TOXINS, animalWater({ ...afterUptake.resources, oxygen }));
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
    waterStressors(COLONY_SPECIES_DATA[species], 0.5, ZERO_TOXINS, animalWater(resources)).find(({ key }) => key === 'shell')!.amount;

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
    expect(readAnimal(COLONY_SPECIES_DATA.nerite).female.lifespanDays * 24 * ageingRate('nerite', tau)).toBeCloseTo(Math.LN2, 4);
    expect(ageingRate('nerite', 2 * tau)).toBeCloseTo(2 * ageingRate('nerite', tau), 15);
  });

  it('leaves the same share of a colony of any size lying, to the nearest whole animals', () => {
    for (const count of [1e4, 2e4]) {
      const { colonies, effects } = runHour(tank([stockColony('pest_snail', count)])).livestock;
      const [{ next, pace, vitality }] = colonies;
      expect(vitality.newCondition).toBe(100);
      const dead = (bodiesIn(effects) * headCount(next!)) / colonyOrganics(next!).grams;
      const due = count * hourlyDraw(ageingRate('pest_snail', pace.tau));
      expect(due).toBeGreaterThan(3);
      expect(Math.abs(dead - due)).toBeLessThan(1);
    }
  });
});

describe('animals dying whole', () => {
  it('costs a colony of any size its share on average, and the last of it as often as that share', () => {
    const runs = 20000;
    const share = 0.04;
    for (const count of [0.4, 1, 1.3, 7.6, 400]) {
      const rng = createRng(3);
      let lost = 0;
      for (let i = 0; i < runs; i++) {
        const taken = wholeLoss(count, share, rng);
        if (Math.round(count) <= 1) expect([0, 1]).toContain(taken);
        lost += taken;
      }
      expect(lost / runs / share).toBeCloseTo(1, 1);
    }
  });

  it('takes no more than the colony there is, whatever the share', () => {
    const rng = createRng(1);
    for (const count of [0, 1e-9, 0.6, 1.5, 2.4, 1e5]) {
      for (const share of [0, 0.5, 0.999, 1]) {
        const lost = wholeLoss(count, share, rng);
        expect(lost).toBeGreaterThanOrEqual(0);
        expect(lost).toBeLessThanOrEqual(1);
      }
    }
  });

  it('takes whole amanos, each body all it held, to the floor or the fish', () => {
    const at = (condition: number): ReturnType<typeof runHour> =>
      runHour(
        tank([{ ...stockColony('amano_shrimp', 1000), condition }], (draft) => {
          draft.fish = [fishRecord({ id: 'angel', species: 'angelfish' })];
        })
      );
    const { livestock: hour, end } = at(40);
    const [{ next, colony, eaten }] = hour.colonies;
    const left = headCount(next!);
    expect(left).toBeLessThan(1000);
    expect(left).toBeCloseTo(Math.round(left), 8);
    const fed = colonyOrganics(colony).grams + sum(Object.values(eaten).map(({ grams }) => grams));
    const bodies = bodiesIn(hour.effects);
    const fishGut = end.fish[0].gut.grams - hour.fish[0].hour.fish.gut.grams;
    expect(colonyOrganics(next!).grams + bodies + fishGut).toBeCloseTo(fed, 10);
  });

  it('leaves the tank’s draws alone where there is no colony, and takes one for each there is', () => {
    const drawn = (colonies: Colony[]): number => {
      const start = tank(colonies);
      return runHour(start).end.rng.counter - start.rng.counter;
    };
    expect(drawn([])).toBe(0);
    expect(drawn([stockColony('nerite', 4), stockColony('amano_shrimp', 4)])).toBe(2);
  });

  it('ends a last animal that lives in want of nothing, once old age takes it', () => {
    let state = tank([stockColony('pest_snail', 1)], (draft) => void (draft.equipment.light.enabled = false));
    state = produce(state, (draft) => void (draft.resources.food = NO_ORGANICS));
    let hours = 0;
    while (state.colonies.length > 0 && hours < 3 * 365 * 24) {
      state = tick(produce(state, (draft) => void (draft.colonies[0].condition = 100)));
      hours++;
    }
    expect(state.colonies).toHaveLength(0);
    expect(state.logs.at(-1)).toMatchObject({ event: 'colony-died', diedOf: 'age' });
  }, 60_000);
});

describe('fish hunting a colony', () => {
  const shoal = (count: number, size = 80, species: Fish['species'] = 'angelfish'): Hunter[] =>
    Array.from({ length: count }, () => hunterOf(fishRecord({ species, size }), REFERENCE));
  const taken = (species: ColonySpecies, hunters: Hunter[], open = 0.5): ReturnType<typeof huntedColony> =>
    huntedColony(species, hunters.map((hunter) => colonyClearance(species, hunter)), open, 80);

  it('presses harder the more of them there are, the bigger they are and the more of it is in the open', () => {
    const { grown, young } = taken('cherry_shrimp', shoal(5));
    expect(grown).toBeGreaterThan(0);
    expect(taken('cherry_shrimp', shoal(10)).young).toBeCloseTo(2 * young, 12);
    expect(taken('cherry_shrimp', shoal(10)).grown).toBeCloseTo(2 * grown, 12);
    expect(taken('cherry_shrimp', shoal(5, 90)).young).toBeGreaterThan(young);
    expect(taken('cherry_shrimp', shoal(5), 1).young).toBeCloseTo(2 * young, 12);
    expect(taken('cherry_shrimp', shoal(5), 0).young).toBe(0);
    expect(taken('cherry_shrimp', []).young).toBe(0);
  });

  it('takes a shrimp’s young where a small fish’s mouth has no room for the grown', () => {
    const { grown, young } = taken('cherry_shrimp', shoal(6, 80, 'neon_tetra'));
    expect(young).toBeGreaterThan(0);
    expect(grown).toBe(0);
  });

  it('is shielded by a shell: a snail its hunters could swallow is caught at its exposure', () => {
    const [hunter] = shoal(1, 90);
    const { meanSize, preyExposure } = COLONY_SPECIES_DATA.pest_snail;
    expect(taken('pest_snail', [hunter], 1).grown).toBeCloseTo(
      (preyExposure * clearance(animalLength('pest_snail', meanSize), hunter)) / 80,
      12
    );
  });

  it('counts every species at a size past its hatchlings’, so its young have growing to do', () => {
    for (const species of COLONY_SPECIES) {
      const p = colonyParams(species);
      expect(COLONY_SPECIES_DATA[species].meanSize).toBeGreaterThan(size(hatchling(p), p));
    }
  });

  it('sums what a young animal faces over its growth, however finely it is stepped', () => {
    const [hunter] = shoal(1);
    for (const species of COLONY_SPECIES) {
      const p = colonyParams(species);
      const { meanSize, preyExposure } = COLONY_SPECIES_DATA[species];
      const step = 0.1;
      let faced = 0;
      for (let at = size(hatchling(p), p); at < meanSize; at += growthRate(p) * (100 - at) * step) {
        faced += ((preyExposure * clearance(animalLength(species, at), hunter)) / 80) * step;
      }
      expect(taken(species, [hunter], 1).young / faced).toBeCloseTo(1, 2);
    }
  });

  it('takes the young first: fewer join the harder the hunt, those taken and lost and joined all the colony raised', () => {
    const colony = fed('cherry_shrimp', 50);
    const [safe, hunted, hard] = [0, 0.5, 3].map((young) =>
      liveColonyHour(openColonyHour(colony, REFERENCE, { fill: 50, hunted: { grown: 0, young } }), 1)
    );
    const joined = (hour: typeof safe): number => headCount(hour.colony) - 50;
    expect(safe.taken.grams).toBe(0);
    expect(joined(hunted)).toBeLessThan(joined(safe));
    expect(joined(hard)).toBeLessThan(joined(hunted));
    expect(hunted.lost.grams).toBeCloseTo(safe.lost.grams, 15);
    const kept = ({ colony: { budget }, taken, lost, burned }: typeof safe): number =>
      budget.reserve + structureOrganics(colonyParams('cherry_shrimp')) * budget.structure + taken.grams + lost.grams + burned;
    expect(kept(hunted)).toBeCloseTo(kept(safe), 12);
  });

  it('feeds the fish what they catch, and what they have no room for is waste', () => {
    const at = (gut: number): ReturnType<typeof runHour> =>
      runHour(
        tank([stockColony('cherry_shrimp', 2000)], (draft) => {
          draft.fish = [fishRecord({ id: 'angel', species: 'angelfish', gut: ofFood(gut) })];
          draft.resources.food = NO_ORGANICS;
        })
      );
    const hungry = at(0);
    expect(heads(hungry.end)).toBeLessThan(2000);
    expect(hungry.end.fish[0].gut.grams).toBeGreaterThan(0);
    const full = at(1);
    expect(full.end.fish[0].gut.grams).toBeLessThan(1);
    expect(full.end.resources.waste.grams).toBeGreaterThan(hungry.end.resources.waste.grams);
  });

  it.each([
    ['', 100],
    [', its condition run out the same hour', 1e-6],
  ])('is told as eaten where the fish take the last of it%s', (_, condition) => {
    const last = tank([{ ...stockColony('cherry_shrimp', 1), condition }], (draft) => void (draft.resources.oxygen = condition === 100 ? draft.resources.oxygen : 0));
    const opened = openColonies(last, tankConditions(last), [], ZERO_TOXINS);
    const pressed = { ...opened, colonies: opened.colonies.map((colony) => ({ ...colony, hunted: { grown: 50, young: 0 } })) };
    const fasting = respondColonies(pressed, 1).colonies.map((colony) => ({ ...colony, food: NO_ORGANICS, carrion: NO_ORGANICS }));
    const { logs, hours } = closeColonies(last, fasting, animalTank(last.resources, last, { flow: 0 }));
    expect(hours[0].vitality.newCondition > 0).toBe(condition === 100);
    expect(hours[0]).toMatchObject({ next: null, diedOf: 'eaten' });
    expect(logs).toMatchObject([{ event: 'colony-died', diedOf: 'eaten' }]);
  });

  it('feeds a small fish the young it takes, where the mean animal is too long for its mouth', () => {
    const neon = fishRecord({ id: 'neon', size: 80 });
    const { end, livestock: hour } = runHour(
      tank([fed('cherry_shrimp', 60)], (draft) => {
        draft.fish = [neon];
        draft.resources.food = NO_ORGANICS;
      })
    );
    const { taken, caught } = hour.colonies[0];
    expect(caught).toBe(0);
    expect(taken.grams).toBeGreaterThan(0);
    expect(end.fish[0].gut.grams).toBeCloseTo(taken.grams, 12);
  });

  it('feeds each catch to the fish that cleared it: the grown to the angelfish, the young to the neon beside it too', () => {
    const [angel, neon] = [fishRecord({ id: 'angel', species: 'angelfish' }), fishRecord({ id: 'neon' })];
    const hunted = tank([fed('cherry_shrimp', 60)], (draft) => void (draft.fish = [angel, neon]));
    const opened = openColonies(hunted, tankConditions(hunted), hunted.fish.map((fish) => fishHunter(fish, REFERENCE)), ZERO_TOXINS);
    const fasting = respondColonies(opened, 1).colonies.map((colony) => ({ ...colony, food: NO_ORGANICS, carrion: NO_ORGANICS }));
    const bare = tank([]);
    const { catches } = closeColonies(bare, fasting, animalTank(bare.resources, bare, { flow: 0 }));
    const [young, grown] = catches.map(({ bites }) => Object.fromEntries(bites.map(({ hunter, litres }) => [hunter, litres])));
    expect(young.angel).toBeGreaterThan(0);
    expect(young.neon).toBeGreaterThan(0);
    expect(grown.angel).toBeGreaterThan(0);
    expect(grown.neon).toBe(0);
  });

  it('is hunted on the oxygen of the hour, not the level it opened at', () => {
    const at = (opening: number, breathed: number): ReturnType<typeof livestockHour>['colonies'][0] =>
      livestockHour(
        tank([fed('cherry_shrimp', 60)], (draft) => {
          draft.fish = [fishRecord({ id: 'angel', species: 'angelfish' })];
          draft.resources.oxygen = opening;
        }),
        breathed
      ).colonies[0];
    const [woken, aired, stifled] = [at(0, 8), at(8, 8), at(8, 0)];
    expect(aired.caught).toBeGreaterThan(0);
    expect(aired.taken.grams).toBeGreaterThan(0);
    expect(woken.caught).toBeCloseTo(aired.caught, 12);
    expect(woken.taken.grams).toBeCloseTo(aired.taken.grams, 12);
    expect(stifled.caught).toBe(0);
    expect(stifled.taken.grams).toBe(0);
  });

  it('loses no smaller a share of its young in stale water, where they are longer growing up', () => {
    const [stale, thin, aired] = [2, 4, 8].map((oxygen) => {
      const { taken, lost } = livestockHour(
        tank([fed('cherry_shrimp', 60)], (draft) => void (draft.fish = [fishRecord({ id: 'neon' })])),
        oxygen
      ).colonies[0];
      return { taken: taken.grams, perCrowdedOut: taken.grams / lost.grams };
    });
    expect(stale.taken).toBeGreaterThan(0);
    expect(thin.taken).toBeLessThan(aired.taken);
    for (const { perCrowdedOut } of [stale, thin]) {
      expect(perCrowdedOut / aired.perCrowdedOut).toBeGreaterThanOrEqual(1 - 1e-9);
    }
  });

  it('leaves what hunters caught in the hour they die lying, and feeds the survivor its own catch alone', () => {
    const dying = Array.from({ length: 100 }, (_, i) => fishRecord({ id: `angel-${i}`, species: 'angelfish', survival: 0, survivalDraw: 0.5 }));
    const fish = [fishRecord({ id: 'neon' }), ...dying];
    const { livestock: hour, end } = runHour(
      tank([fed('cherry_shrimp', 60)], (draft) => {
        draft.fish = fish;
        draft.resources.food = NO_ORGANICS;
      })
    );
    expect(end.fish.map(({ id }) => id)).toEqual(['neon']);

    const [{ colony, eaten, taken, next }] = hour.colonies;
    const cleared = hour.fish.map(({ found, hour: { pace } }) => colonyClearance('cherry_shrimp', hunterOf(found, pace)).young);
    const swallowed = end.fish[0].gut.grams - hour.fish[0].hour.fish.gut.grams;
    expect(swallowed).toBeGreaterThan(0);
    expect(swallowed).toBeCloseTo((taken.grams * cleared[0]) / sum(cleared), 12);

    const left = sum(
      hour.effects.flatMap((e) => (e.resource === 'carrion' && ['fish-death', 'colony-death'].includes(e.cause) ? [e.delta.grams] : []))
    );
    const bodies = sum(hour.fish.slice(1).map(({ hour: { fish: dead } }) => fishOrganics(dead) + dead.gut.grams));
    const colonyLost = addOrganics(colonyOrganics(colony), taken, ...Object.values(eaten)).grams - colonyOrganics(next!).grams;
    expect(colonyLost).toBeGreaterThan(taken.grams);
    expect(swallowed + left).toBeCloseTo(bodies + colonyLost, 10);
  });

  it('feeds a nearly full hunter evenly off a fry it killed and what it caught of the colony in the same hour', () => {
    const hunter = fishRecord({ id: 'angel', species: 'angelfish', size: 60 });
    const at = (fullness: number): { swallowed: number; fry: number; fryLeft: number; colonyLeft: number } => {
      const { livestock: hour, end } = runHour(
        tank([stockColony('cherry_shrimp', 2000)], (draft) => {
          draft.fish = [
            { ...hunter, gut: ofFood(fullness * gutCapacity(hunter, REFERENCE)) },
            fishRecord({ id: 'fry', size: 15, survivalDraw: 1 }),
          ];
          draft.resources.food = NO_ORGANICS;
        })
      );
      expect(end.fish.map(({ id }) => id)).toEqual(['angel']);
      const wasted = (cause: Cause): number =>
        sum(hour.effects.flatMap((e) => (e.cause === cause && e.resource === 'carrion' ? [e.delta.grams] : [])));
      const found = {
        swallowed: end.fish[0].gut.grams - hour.fish[0].hour.fish.gut.grams,
        fry: fishOrganics(hour.fish[1].hour.fish),
        fryLeft: wasted('fish-death'),
        colonyLeft: wasted('colony-death'),
      };
      const [{ colony, eaten, taken, next }] = hour.colonies;
      const colonyLost = addOrganics(colonyOrganics(colony), taken, ...Object.values(eaten)).grams - colonyOrganics(next!).grams;
      expect(found.swallowed + found.fryLeft + found.colonyLeft).toBeCloseTo(found.fry + colonyLost, 12);
      return found;
    };
    const hungry = at(0);
    const full = at(1);
    const caught = hungry.swallowed + hungry.fryLeft - hungry.fry;
    const fryEaten = full.fry - full.fryLeft;
    const colonyEaten = caught - (full.colonyLeft - hungry.colonyLeft);

    expect(hungry.fryLeft / hungry.fry).toBeLessThan(1e-6);
    expect(caught).toBeGreaterThan(0);
    expect(colonyEaten).toBeGreaterThan(0);
    expect(fryEaten / full.fry).toBeLessThan(1);
    expect(fryEaten / full.fry).toBeCloseTo(colonyEaten / caught, 6);
  });

  it('thins a colony against the same one without them', () => {
    const stocked = (fish: boolean): SimulationState =>
      tank([stockColony('cherry_shrimp', 100)], (draft) => {
        if (fish) draft.fish = Array.from({ length: 6 }, (_, i) => fishRecord({ id: `f${i}` }));
      });
    const month = (state: SimulationState): SimulationState => {
      let running = state;
      for (let day = 0; day < 30; day++) running = run(produce(running, (draft) => void (draft.resources.food = ofFood(0.1))), 24);
      return running;
    };
    expect(heads(month(stocked(true)))).toBeLessThan(heads(month(stocked(false))));
  });
});

describe('a shrimp in the water', () => {
  const charge = (species: ColonySpecies, key: string, resources: SimulationState['resources'], load = ZERO_TOXINS): number => {
    const traits = COLONY_SPECIES_DATA[species];
    return waterStressors(traits, traits.hardiness, load, animalWater(resources)).find((f) => f.key === key)!.amount;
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
    const full = COLONY_SPECIES_DATA.pest_snail.habitatDensity * colonyHabitat(tankConditions(state), state.plants);
    expect(habitatFill(colony, colonyHabitat(tankConditions(state), state.plants))).toBeCloseTo((100 * 12) / full, 10);
    expect(colonyMass(stockColony('pest_snail', 24)) / colonyMass(colony)).toBeCloseTo(2, 12);
  });
});
