import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { produce } from 'immer';
import { processBodies } from './bodies.js';
import { tankPaces } from './index.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState, Fish, Clutch } from '../state.js';
import { debParams, FISH_SPECIES_DATA, type FishSpecies } from '../livestock/species.js';
import type { LogEntry } from '../core/logging.js';
import { ANIMAL_OXYGEN_HALF_SATURATION } from '../systems/metabolism.js';
import { ZERO_TOXINS } from './toxins.js';
import { hatchling, organics, wetMass } from '../systems/deb.js';
import { eggLength, eggOrganics, FISH_COMPOSITION, fishMass, fishOrganics } from '../systems/fish-body.js';
import { clearance, hunterOf } from '../systems/predation.js';
import { gutCapacity } from '../systems/digestion.js';
import { spawnsAt } from '../systems/brood.js';
import { clutchOrganics, developmentRate, developClutch, embryoShortfallRate } from '../systems/clutch.js';
import { calculateO2Saturation } from '../core/gases.js';
import { oxygenPace } from '../systems/reserve.js';
import { fishRecord, holdingEggs } from '../tests/fish.js';
import { toxinEdges } from './tolerance.js';
import { ofFood } from '../tests/organics.js';
import { livestockHour } from '../tests/livestock.js';
import { NO_ORGANICS, portion } from '../core/organics.js';
import { waterToxins } from '../systems/toxicokinetics.js';
import { tankConditions } from '../conditions.js';

let idSeq = 0;
function mkFish(o: Partial<Fish> = {}): Fish {
  return fishRecord({ id: `f${idSeq++}`, species: 'guppy', sex: 'female', ...o });
}

/** A male whose buffer fathers `eggs` eggs at his species' share. */
const fathering = (male: Fish, eggs: number): Fish =>
  holdingEggs(male, eggs * FISH_SPECIES_DATA[male.species].breeding.maleShare);

function withTank(fish: Fish[], clutches: Clutch[] = [], seed = 1): SimulationState {
  return produce(createSimulation({ tankCapacity: 100 }, seed), (draft) => {
    draft.fish = fish;
    draft.clutches = clutches;
  });
}

const pacesIn = (state: SimulationState): ReturnType<typeof tankPaces> => tankPaces(state, tankConditions(state));
const breed = (state: SimulationState): ReturnType<typeof processBodies> => processBodies(state, tankConditions(state));
/** The tank with every clutch an hour of development on. */
const developed = (state: SimulationState): SimulationState =>
  produce(state, (draft) => {
    const { temperature, oxygen } = draft.resources;
    const omega = oxygenPace(oxygen, calculateO2Saturation(temperature), ANIMAL_OXYGEN_HALF_SATURATION);
    draft.clutches = draft.clutches.map((clutch) => developClutch(clutch, temperature, omega).clutch);
  });
const born = (before: Fish[], after: Fish[]): Fish[] => after.slice(before.length);
const events = (s: SimulationState, e: string): LogEntry[] => s.logs.filter((l) => l.event === e);
const egg = eggOrganics;
const wasteOf = (out: ReturnType<typeof processBodies>): number =>
  out.effects.reduce((sum, e) => (e.resource === 'waste' ? sum + e.delta.grams : sum), 0);


/** Grams of organics the fish and their clutches hold, guts included. */
const held = ({ fish, clutches }: SimulationState): number =>
  fish.reduce((sum, f) => sum + fishOrganics(f) + f.gut.grams, 0) + clutches.reduce((sum, c) => sum + clutchOrganics(c), 0);

/** Grams of carbon the same hold. */
const heldCarbon = ({ fish, clutches }: SimulationState): number =>
  fish.reduce((sum, f) => sum + fishOrganics(f) * FISH_COMPOSITION.carbon + f.gut.carbon, 0) +
  clutches.reduce((sum, c) => sum + clutchOrganics(c) * FISH_COMPOSITION.carbon, 0);

describe('processBodies', () => {
  it('no-ops an empty tank', () => {
    const out = breed(withTank([]));
    expect(out.state.fish).toHaveLength(0);
    expect(out.effects).toHaveLength(0);
  });

  for (const species of Object.keys(FISH_SPECIES_DATA) as FishSpecies[]) {
    it(`${species} spawns once her buffer holds her bout, and not a hair short of it`, () => {
      const bout = spawnsAt(species);
      const male = fathering(mkFish({ species, sex: 'male' }), 2 * bout);
      expect(breed(withTank([holdingEggs(mkFish({ species }), bout + 0.0001), male])).state.clutches).toHaveLength(1);
      expect(breed(withTank([holdingEggs(mkFish({ species }), bout - 0.0001), male])).state.clutches).toHaveLength(0);
    });

    it(`${species} lays the eggs fathered, undeveloped, and keeps the rest`, () => {
      const bout = spawnsAt(species);
      const she = holdingEggs(mkFish({ species }), bout + 9.5);
      const out = breed(withTank([she, fathering(mkFish({ species, sex: 'male' }), bout + 3.2)]));
      const [clutch] = out.state.clutches;
      expect(clutch.eggs).toBe(bout + 3);
      expect(clutch.development).toBe(0);
      expect(out.state.fish[0].budget.broodBuffer / egg(species)).toBeCloseTo(6.5, 8);
    });
  }

  it('a lone female bears nothing and keeps her eggs', () => {
    const tank = withTank([holdingEggs(mkFish({ species: 'neon_tetra' }), spawnsAt('neon_tetra') + 0.5)]);
    const out = breed(tank);
    expect(out.state.clutches).toHaveLength(0);
    expect(out.state.fish).toEqual(tank.fish);
    expect(out.effects).toHaveLength(0);
    expect(out.bred.size).toBe(0);
  });

  it('hatches a clutch when its development completes, not before', () => {
    const clutch = (development: number): Clutch => ({ id: 'c', species: 'neon_tetra', eggs: 12, development });

    const before = breed(withTank([], [clutch(0.9999)]));
    expect(before.state.clutches).toHaveLength(1);
    expect(before.state.fish).toHaveLength(0);

    const at = breed(withTank([], [clutch(1)]));
    expect(at.state.clutches).toHaveLength(0);
    const hatched = at.state.fish.length;
    expect(hatched).toBeGreaterThan(0);
    expect(hatched + wasteOf(at) / egg('neon_tetra', 1)).toBeCloseTo(12, 10);
    expect(events(at.state, 'eggs-hatched')[0].count).toBe(hatched);
  });

  it('a livebearer gives birth to its carried clutch', () => {
    const mother = mkFish({ id: 'mother' });
    const brood: Clutch = { id: 'c', species: 'guppy', eggs: 8, development: 1, motherId: 'mother' };
    const out = breed(withTank([mother], [brood]));
    const fry = born([mother], out.state.fish).length;
    expect(fry).toBeGreaterThan(0);
    expect(fry + wasteOf(out) / egg('guppy', 1)).toBeCloseTo(8, 10);
    expect(events(out.state, 'fry-born')[0].count).toBe(fry);
  });

  it('hatches one-egg broods as often as their eggs are due to survive, one seed always the same way', () => {
    const temperature = FISH_SPECIES_DATA.guppy.temperatureRange[1] + 6;
    const lossRate = embryoShortfallRate('guppy', temperature);
    const hours = Math.round(Math.log(3 / 2) / lossRate);
    const development = 1 - (hours - 0.5) * developmentRate('guppy', temperature);
    expect(development).toBeGreaterThan(0);
    const mothers = Array.from({ length: 20 }, (_, i) => mkFish({ id: `mother-${i}` }));
    const broods = mothers.map(({ id }): Clutch => ({ id: `of-${id}`, species: 'guppy', eggs: 1, development, motherId: id }));
    const fryOf = (seed: number): Fish[] => {
      let state = produce(withTank(mothers, broods, seed), (draft) => {
        draft.resources.temperature = temperature;
      });
      for (let hour = 0; hour < hours; hour++) state = breed(developed(state)).state;
      expect(state.clutches).toHaveLength(0);
      return born(mothers, state.fish);
    };
    const seeds = 40;
    const eggs = seeds * broods.length;
    let fry = 0;
    for (let seed = 1; seed <= seeds; seed++) fry += fryOf(seed).length;
    const expected = Math.exp(-lossRate * hours);
    expect(Math.abs(fry / eggs - expected)).toBeLessThan(4 * Math.sqrt((expected * (1 - expected)) / eggs));
    expect(fryOf(3)).toEqual(fryOf(3));
  });

  it('drops a clutch the hour its last egg dies, freeing its mother to brood', () => {
    const mother = mkFish({ id: 'mother', load: { ...ZERO_TOXINS, nitrite: 1e6 } });
    const brood: Clutch = { id: 'c', species: 'guppy', eggs: 1, development: 0, motherId: 'mother' };
    let state = withTank([mother], [brood]);
    let waste = 0;
    for (let hour = 0; hour < 500 && state.clutches.length > 0; hour++) {
      const out = breed(state);
      state = out.state;
      waste += wasteOf(out);
    }
    expect(state.clutches).toHaveLength(0);
    expect(state.fish).toHaveLength(1);
    expect(waste).toBeCloseTo(egg('guppy'), 12);
  });

  it('a livebearer carries her brood, and an egg-layer leaves hers', () => {
    for (const species of ['guppy', 'neon_tetra'] as const) {
      const bout = spawnsAt(species);
      const she = holdingEggs(mkFish({ id: `she-${species}`, species }), bout + 4);
      const [clutch] = breed(withTank([she, fathering(mkFish({ species, sex: 'male' }), bout)])).state.clutches;
      expect(clutch.motherId).toBe(species === 'guppy' ? she.id : undefined);
    }
  });

  it('a gestating female spawns again only once she has given birth', () => {
    const she = holdingEggs(mkFish({ id: 'she' }), 20);
    const carrying: Clutch = { id: 'c', species: 'guppy', eggs: 5, development: 0.1, motherId: 'she' };
    const out = breed(withTank([she, fathering(mkFish({ sex: 'male' }), 20)], [carrying]));
    expect(out.state.clutches.map((c) => c.id)).toEqual(['c']);
    expect(events(out.state, 'eggs-laid')).toHaveLength(0);
  });

  it('a carried brood dies with its mother, every egg left lying with her when nothing eats her', () => {
    const dying = (clutches: Clutch[]): SimulationState =>
      produce(withTank([mkFish({ id: 'mother', health: 0.01 })], clutches), (draft) => {
        draft.resources.oxygen = 0;
      });
    const brood: Clutch = { id: 'c', species: 'guppy', eggs: 12, development: 0.5, motherId: 'mother' };
    const bodyLeft = (state: SimulationState): number => {
      const out = livestockHour(state);
      expect(out.state.fish).toHaveLength(0);
      expect(out.state.clutches).toHaveLength(0);
      return deltaOf(out.effects.find((e) => e.cause === 'fish-death')!);
    };
    expect(bodyLeft(dying([brood])) - bodyLeft(dying([]))).toBeCloseTo(12 * egg('guppy', 0.5), 12);
    const second: Clutch = { ...brood, id: 'd', eggs: 5 };
    expect(bodyLeft(dying([brood, second])) - bodyLeft(dying([]))).toBeCloseTo(17 * egg('guppy', 0.5), 12);
  });

  const past = Math.E * toxinEdges(FISH_SPECIES_DATA.guppy.hardiness, FISH_SPECIES_DATA.guppy.toxinEdges).nitrite;

  it('thins a carried brood by its mother’s own hardiness, a hardier mother keeping more', () => {
    const left = (hardinessOffset: number): number => {
      const mother = mkFish({ id: 'mother', hardinessOffset, load: { ...ZERO_TOXINS, nitrite: past } });
      const brood: Clutch = { id: 'c', species: 'guppy', eggs: 10_000, development: 0, motherId: 'mother' };
      return breed(withTank([mother], [brood])).state.clutches[0].eggs;
    };
    expect(left(0)).toBeLessThan(10_000);
    expect(left(0.1)).toBeGreaterThan(left(0));
    expect(left(-0.1)).toBeLessThan(left(0));
  });

  it('thins a carried brood on its mother’s load, not the water, a loaded mother losing more of it', () => {
    const left = (load: Fish['load'], nitritePpm: number): number => {
      const mother = mkFish({ id: 'mother', load });
      const brood: Clutch = { id: 'c', species: 'guppy', eggs: 10_000, development: 0, motherId: 'mother' };
      const state = produce(withTank([mother], [brood]), (draft) => {
        draft.resources.nitrite = nitritePpm * draft.resources.water;
      });
      return breed(state).state.clutches[0].eggs;
    };
    expect(left(ZERO_TOXINS, past)).toBe(left(ZERO_TOXINS, 0));
    expect(left({ ...ZERO_TOXINS, nitrite: past }, past)).toBeLessThan(left(ZERO_TOXINS, past));
  });

  it('thins a laid clutch on the water, not the load of the fish beside it', () => {
    const left = (load: Fish['load'], nitritePpm: number): number => {
      const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 10_000, development: 0 };
      const state = produce(withTank([mkFish({ sex: 'male', load })], [clutch]), (draft) => {
        draft.resources.nitrite = nitritePpm * draft.resources.water;
      });
      return breed(state).state.clutches[0].eggs;
    };
    expect(left({ ammonia: 1, nitrite: 20, nitrate: 2000, co2: 0 }, 0)).toBe(left(ZERO_TOXINS, 0));
    expect(left(ZERO_TOXINS, 5)).toBeLessThan(left(ZERO_TOXINS, 0));
  });

  it('hatches each egg into a hatchling on the organics it still holds, the dead to waste', () => {
    const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 7, development: 1 };
    const p = debParams('neon_tetra');
    const out = breed(withTank([], [clutch]));
    const hatched = out.state.fish.length;
    expect(hatched).toBeGreaterThan(0);
    for (const fry of out.state.fish) {
      expect(fry.budget).toEqual(hatchling(p));
      expect(fry.gut).toEqual(NO_ORGANICS);
      expect(fry.age).toBe(0);
      expect(fry.survival).toBe(1);
    }
    expect(wasteOf(out)).toBeCloseTo((clutch.eggs - hatched) * organics(hatchling(p), p), 15);
  });

  it('hatches fry carrying the load their clutch read: a laid clutch the water’s, a carried brood its mother’s', () => {
    const laid = produce(withTank([], [{ id: 'c', species: 'neon_tetra', eggs: 5, development: 1 }]), (draft) => {
      draft.resources.nitrite = 2 * draft.resources.water;
    });
    const hatched = breed(laid).state.fish;
    expect(hatched.length).toBeGreaterThan(0);
    for (const fry of hatched) expect(fry.load).toEqual(waterToxins(laid.resources));

    const mother = mkFish({ id: 'mother', load: { ...ZERO_TOXINS, nitrite: 2 } });
    const brood: Clutch = { id: 'b', species: 'guppy', eggs: 5, development: 1, motherId: 'mother' };
    const carried = born([mother], breed(withTank([mother], [brood])).state.fish);
    expect(carried.length).toBeGreaterThan(0);
    for (const fry of carried) expect(fry.load).toEqual(mother.load);
  });

  it('hatches about half of each sex, each weighing its egg', () => {
    const clutch: Clutch = { id: 'c', species: 'guppy', eggs: 3000, development: 1 };
    const out = breed(withTank([], [clutch]));
    const hatched = out.state.fish;

    expect(hatched.length + wasteOf(out) / egg('guppy', 1)).toBeCloseTo(clutch.eggs, 8);
    for (const f of hatched.slice(0, 50)) {
      expect(fishMass(f)).toBe(wetMass(hatchling(debParams('guppy')), debParams('guppy')));
      expect(f.health).toBeGreaterThanOrEqual(95);
    }
    const males = hatched.filter((f) => f.sex === 'male').length / hatched.length;
    expect(males).toBeGreaterThan(0.45);
    expect(males).toBeLessThan(0.55);
  });

  it('closes its ledger in grams and carbon: what the fish and their clutches lose is waste, and nothing is burned', () => {
    const tanks = [
      withTank([mkFish({ id: 'a', species: 'neon_tetra', sex: 'male' })], [
        { id: 'c', species: 'neon_tetra', eggs: 40, development: 1 },
      ]),
      withTank([holdingEggs(mkFish({ id: 'she' }), 30.7), fathering(mkFish({ id: 'he', sex: 'male' }), 11.2)]),
      withTank(
        [
          holdingEggs(mkFish({ species: 'betta' }), spawnsAt('betta') + 6),
          fathering(mkFish({ species: 'betta', sex: 'male' }), 20),
        ],
        [{ id: 'c', species: 'corydoras', eggs: 30, development: 0.2 }]
      ),
    ];
    for (const tank of tanks) {
      const out = breed(tank);
      expect(held(tank) - held(out.state)).toBeCloseTo(out.waste.grams, 15);
      expect(heldCarbon(tank) - heldCarbon(out.state)).toBeCloseTo(out.waste.carbon, 15);
      expect(wasteOf(out)).toBeCloseTo(out.waste.grams, 15);
    }
  });

  it('feeds eaten eggs to a gut only as far as it has room, the rest to waste', () => {
    const full = mkFish({ id: 'full', species: 'angelfish', sex: 'male' });
    const [pace] = pacesIn(withTank([full]));
    const stuffed = { ...full, gut: portion(FISH_COMPOSITION, gutCapacity(full, pace)) };
    const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 40, development: 0 };
    const out = breed(withTank([stuffed], [clutch]));

    const eaten = (clutch.eggs - out.state.clutches[0].eggs) * egg('neon_tetra');
    expect(eaten).toBeGreaterThan(0);
    expect(out.state.fish[0].gut).toEqual(stuffed.gut);
    expect(wasteOf(out)).toBeCloseTo(eaten, 12);
  });

  it('feeds the eggs the fish eat to their guts by the water each clears of them, and nothing is lost on the way', () => {
    const big = mkFish({ id: 'big', species: 'angelfish', sex: 'male' });
    const small = mkFish({ id: 'small', species: 'neon_tetra', sex: 'male' });
    const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 40, development: 0 };
    const out = breed(withTank([big, small], [clutch]));

    const [bigAfter, smallAfter] = out.state.fish;
    const eaten = (clutch.eggs - out.state.clutches[0].eggs) * egg('neon_tetra');
    expect(bigAfter.gut.grams + smallAfter.gut.grams + wasteOf(out)).toBeCloseTo(eaten, 12);
    expect(bigAfter.gut.carbon + smallAfter.gut.carbon + out.waste.carbon).toBeCloseTo(eaten * FISH_COMPOSITION.carbon, 12);
    const paces = pacesIn(withTank([big, small]));
    const [clears, clearsLess] = [big, small].map((fish, i) =>
      clearance(eggLength('neon_tetra'), hunterOf(fish, paces[i]))
    );
    expect(bigAfter.gut.grams / smallAfter.gut.grams).toBeCloseTo(clears / clearsLess, 8);
  });

  it('leaves a guarded clutch to the parents that guard it: they eat none, and another of their kind does', () => {
    const angel = (id: string, sex: Fish['sex']): Fish => mkFish({ id, species: 'angelfish', sex });
    const [she, he] = [holdingEggs(angel('she', 'female'), 310), fathering(angel('he', 'male'), 310)];
    const guarded = breed(withTank([she, he])).state;
    const [clutch] = guarded.clutches;
    expect(clutch.guardIds).toEqual(['she', 'he']);
    expect(breed(guarded).state.clutches[0].eggs).toBe(clutch.eggs);
    const visited = { ...guarded, fish: [...guarded.fish, angel('other', 'female')] };
    expect(breed(visited).state.clutches[0].eggs).toBeLessThan(clutch.eggs);
  });

  it('names a guard only of the sex its species has stay, and none where it leaves its eggs', () => {
    const guardsOf = (species: FishSpecies): string[] | undefined => {
      const bout = spawnsAt(species);
      const she = holdingEggs(mkFish({ id: 'she', species }), bout + 1);
      const he = fathering(mkFish({ id: 'he', species, sex: 'male' }), bout + 1);
      return breed(withTank([she, he])).state.clutches[0].guardIds;
    };
    expect(guardsOf('betta')).toEqual(['he']);
    expect(guardsOf('corydoras')).toBeUndefined();
    expect(guardsOf('guppy')).toBeUndefined();
  });

  it('shares the eggs of every clutch in the hour alike, whichever clutch comes first', () => {
    const fish = [mkFish({ id: 'big', species: 'angelfish', sex: 'male', gut: ofFood(0.0123) }), mkFish({ id: 'small', species: 'neon_tetra', sex: 'male' })];
    const neon: Clutch = { id: 'n', species: 'neon_tetra', eggs: 400, development: 0 };
    const cory: Clutch = { id: 'c', species: 'corydoras', eggs: 200, development: 0 };

    const one = breed(withTank(fish, [neon, cory]));
    const other = breed(withTank(fish, [cory, neon]));

    expect(one.state.fish[0].gut.grams).toBeGreaterThan(fish[0].gut.grams);
    expect(other.state.fish.map((f) => f.gut)).toEqual(one.state.fish.map((f) => f.gut));
    expect(wasteOf(other)).toBeCloseTo(wasteOf(one), 15);
  });
});

describe('typed log events', () => {
  it('death logs carry a fish-died discriminator', () => {
    const state = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.fish = [mkFish({ health: 1 })];
      draft.resources.oxygen = 0;
    });
    const out = livestockHour(state);
    expect(out.state.fish).toHaveLength(0);
    expect(events(out.state, 'fish-died')).toHaveLength(1);
  });
});
