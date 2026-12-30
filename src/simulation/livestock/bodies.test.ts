import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { produce } from 'immer';
import { processBodies } from './bodies.js';
import { processLivestock, tankPaces } from './index.js';
import { createSimulation, type SimulationState, type Fish, type Clutch } from '../state.js';
import { debParams, FISH_SPECIES_DATA, speciesPace, type FishSpecies } from '../livestock/species.js';
import type { LogEntry } from '../core/logging.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { hourlyDraw } from '../core/kinetics.js';
import { hatchling, organics } from '../systems/deb.js';
import { eggMass, eggOrganics, FISH_COMPOSITION, fishMass, fishOrganics } from '../systems/fish-body.js';
import { gutCapacity } from '../systems/digestion.js';
import { spawnsAt } from '../systems/brood.js';
import { clutchOrganics, developmentRate, embryoShortfallRate } from '../systems/clutch.js';
import { fishRecord, holdingEggs } from '../tests/fish.js';
import { ofFood } from '../tests/organics.js';
import { NO_ORGANICS } from '../core/organics.js';
import { ZERO_TOXINS } from '../config/livestock.js';
import { waterToxins } from '../systems/toxicokinetics.js';

let idSeq = 0;
function mkFish(o: Partial<Fish> = {}): Fish {
  return fishRecord({ id: `f${idSeq++}`, species: 'guppy', sex: 'female', ...o });
}

/** A male whose buffer fathers `eggs` eggs at his species' share. */
const fathering = (male: Fish, eggs: number): Fish =>
  holdingEggs(male, eggs * FISH_SPECIES_DATA[male.species].breeding.maleShare);

function withTank(fish: Fish[], clutches: Clutch[] = [], seed = 1): SimulationState {
  return produce(createSimulation({ tankCapacity: 100 }, undefined, seed), (draft) => {
    draft.fish = fish;
    draft.clutches = clutches;
  });
}

const breed = (state: SimulationState): ReturnType<typeof processBodies> => processBodies(state, DEFAULT_CONFIG);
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

    it(`${species} lays every egg her buffer holds, a clutch of the eggs fathered, undeveloped`, () => {
      const bout = spawnsAt(species);
      const she = holdingEggs(mkFish({ species }), bout + 9.5);
      const out = breed(withTank([she, fathering(mkFish({ species, sex: 'male' }), bout + 3.2)]));
      const [clutch] = out.state.clutches;
      expect(clutch.eggs).toBe(bout + 3);
      expect(clutch.development).toBe(0);
      expect(out.state.fish[0].budget.broodBuffer).toBeLessThan(debParams(species).E0 / debParams(species).kappaR);
    });
  }

  it('a lone female resorbs her eggs and bears nothing, every gram drawn burned', () => {
    const she = holdingEggs(mkFish({ species: 'neon_tetra' }), spawnsAt('neon_tetra') + 0.5);
    const out = breed(withTank([she]));
    expect(out.state.clutches).toHaveLength(0);
    expect(out.state.fish[0].budget.broodBuffer).toBeLessThan(she.budget.broodBuffer);
    expect(out.burned).toBeCloseTo(she.budget.broodBuffer - out.state.fish[0].budget.broodBuffer, 15);
  });

  it('hatches a clutch when its development completes, not before', () => {
    const clutch = (development: number): Clutch => ({ id: 'c', species: 'neon_tetra', eggs: 12, development });

    const before = breed(withTank([], [clutch(0.5)]));
    expect(before.state.clutches).toHaveLength(1);
    expect(before.state.clutches[0].development).toBeGreaterThan(0.5);
    expect(before.state.fish).toHaveLength(0);

    const at = breed(withTank([], [clutch(0.9999)]));
    expect(at.state.clutches).toHaveLength(0);
    const hatched = at.state.fish.length;
    expect(hatched).toBeGreaterThan(0);
    expect(hatched + wasteOf(at) / egg('neon_tetra')).toBeCloseTo(12, 10);
    expect(events(at.state, 'eggs-hatched')[0].count).toBe(hatched);
  });

  it('a livebearer gives birth to its carried clutch', () => {
    const mother = mkFish({ id: 'mother' });
    const brood: Clutch = { id: 'c', species: 'guppy', eggs: 8, development: 0.9999, motherId: 'mother' };
    const out = breed(withTank([mother], [brood]));
    const fry = born([mother], out.state.fish).length;
    expect(fry).toBeGreaterThan(0);
    expect(fry + wasteOf(out) / egg('guppy')).toBeCloseTo(8, 10);
    expect(events(out.state, 'fry-born')[0].count).toBe(fry);
  });

  it('hatches one-egg broods as often as their eggs are due to survive, one seed always the same way', () => {
    const { temperature } = createSimulation({ tankCapacity: 100 }).resources;
    const hours = Math.ceil(1 / developmentRate('guppy', temperature));
    const carried = (seed: number): SimulationState => {
      const brood: Clutch = { id: 'c', species: 'guppy', eggs: 1, development: 0, motherId: 'mother' };
      let state = withTank([mkFish({ id: 'mother' })], [brood], seed);
      for (let hour = 0; hour < hours; hour++) state = breed(state).state;
      expect(state.clutches).toHaveLength(0);
      return state;
    };
    const runs = 300;
    let fry = 0;
    for (let seed = 1; seed <= runs; seed++) fry += carried(seed).fish.length - 1;
    const expected = Math.exp(-embryoShortfallRate('guppy', temperature) * hours);
    expect(expected).toBeGreaterThan(0.5);
    expect(Math.abs(fry / runs - expected)).toBeLessThan(4 * Math.sqrt((expected * (1 - expected)) / runs));
    expect(born([mkFish()], carried(3).fish)).toEqual(born([mkFish()], carried(3).fish));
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

  it('a carried brood dies with its mother, every egg to waste when nothing eats her', () => {
    const dying = (clutches: Clutch[]): SimulationState =>
      produce(withTank([mkFish({ id: 'mother', health: 0.01 })], clutches), (draft) => {
        draft.resources.oxygen = 0;
      });
    const brood: Clutch = { id: 'c', species: 'guppy', eggs: 12, development: 0.5, motherId: 'mother' };
    const deathWaste = (state: SimulationState): number => {
      const out = processLivestock(state, DEFAULT_CONFIG);
      expect(out.state.fish).toHaveLength(0);
      expect(out.state.clutches).toHaveLength(0);
      return deltaOf(out.effects.find((e) => e.source === 'fish-death')!);
    };
    expect(deathWaste(dying([brood])) - deathWaste(dying([]))).toBeCloseTo(12 * egg('guppy'), 12);
    const second: Clutch = { ...brood, id: 'd', eggs: 5 };
    expect(deathWaste(dying([brood, second])) - deathWaste(dying([]))).toBeCloseTo(17 * egg('guppy'), 12);
  });

  it('thins a carried brood by its mother’s own hardiness, a hardier mother keeping more', () => {
    const left = (hardinessOffset: number): number => {
      const mother = mkFish({ id: 'mother', hardinessOffset, load: { ...ZERO_TOXINS, nitrite: 20 } });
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
    expect(left(ZERO_TOXINS, 5)).toBe(left(ZERO_TOXINS, 0));
    expect(left({ ...ZERO_TOXINS, nitrite: 5 }, 5)).toBeLessThan(left(ZERO_TOXINS, 5));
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

  it('hatches each egg into a hatchling, the reserve its embryo spent burned, the dead to waste', () => {
    const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 7, development: 0.9999 };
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
    expect(wasteOf(out)).toBeCloseTo((clutch.eggs - hatched) * p.E0, 15);
    expect(out.burned).toBeCloseTo(hatched * (p.E0 - organics(hatchling(p), p)), 15);
    expect(out.burned).toBeGreaterThan(0);
  });

  it('hatches fry carrying the load their clutch read: a laid clutch the water’s, a carried brood its mother’s', () => {
    const laid = produce(withTank([], [{ id: 'c', species: 'neon_tetra', eggs: 5, development: 0.9999 }]), (draft) => {
      draft.resources.nitrite = 2 * draft.resources.water;
    });
    const hatched = breed(laid).state.fish;
    expect(hatched.length).toBeGreaterThan(0);
    for (const fry of hatched) expect(fry.load).toEqual(waterToxins(laid.resources));

    const mother = mkFish({ id: 'mother', load: { ...ZERO_TOXINS, nitrite: 2 } });
    const brood: Clutch = { id: 'b', species: 'guppy', eggs: 5, development: 0.9999, motherId: 'mother' };
    const carried = born([mother], breed(withTank([mother], [brood])).state.fish);
    expect(carried.length).toBeGreaterThan(0);
    for (const fry of carried) expect(fry.load).toEqual(mother.load);
  });

  it('hatches about half of each sex, each weighing its egg', () => {
    const clutch: Clutch = { id: 'c', species: 'guppy', eggs: 3000, development: 0.9999 };
    const out = breed(withTank([], [clutch]));
    const hatched = out.state.fish;

    expect(hatched.length + wasteOf(out) / egg('guppy')).toBeCloseTo(clutch.eggs, 8);
    for (const f of hatched.slice(0, 50)) {
      expect(fishMass(f)).toBe(eggMass('guppy'));
      expect(f.health).toBeGreaterThanOrEqual(95);
    }
    const males = hatched.filter((f) => f.sex === 'male').length / hatched.length;
    expect(males).toBeGreaterThan(0.45);
    expect(males).toBeLessThan(0.55);
  });

  it('closes its ledger in grams and carbon: what the fish and their clutches lose is the waste and the burn', () => {
    const tanks = [
      withTank([mkFish({ id: 'a', species: 'neon_tetra', sex: 'male' })], [
        { id: 'c', species: 'neon_tetra', eggs: 40, development: 0.9999 },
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
      expect(held(tank) - held(out.state)).toBeCloseTo(out.waste.grams + out.burned, 15);
      expect(heldCarbon(tank) - heldCarbon(out.state)).toBeCloseTo(out.waste.carbon + out.burned * FISH_COMPOSITION.carbon, 15);
      expect(wasteOf(out)).toBeCloseTo(out.waste.grams, 15);
    }
  });

  it('feeds eaten eggs to a gut only as far as it has room, the rest to waste', () => {
    const full = mkFish({ id: 'full', species: 'angelfish', sex: 'male' });
    const [pace] = tankPaces(withTank([full]), DEFAULT_CONFIG);
    const stuffed = { ...full, gut: ofFood(gutCapacity(full, pace)) };
    const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 40, development: 0 };
    const out = breed(withTank([stuffed], [clutch]));

    const eaten = (clutch.eggs - out.state.clutches[0].eggs) * egg('neon_tetra');
    expect(eaten).toBeGreaterThan(0);
    expect(out.state.fish[0].gut).toEqual(stuffed.gut);
    expect(wasteOf(out)).toBeCloseTo(eaten, 12);
  });

  it('feeds the eggs the fish eat to their guts by the grams they outweigh an egg, and nothing is lost on the way', () => {
    const big = mkFish({ id: 'big', species: 'angelfish', sex: 'male' });
    const small = mkFish({ id: 'small', species: 'neon_tetra', sex: 'male' });
    const clutch: Clutch = { id: 'c', species: 'neon_tetra', eggs: 40, development: 0 };
    const out = breed(withTank([big, small], [clutch]));

    const [bigAfter, smallAfter] = out.state.fish;
    const eaten = (clutch.eggs - out.state.clutches[0].eggs) * egg('neon_tetra');
    expect(bigAfter.gut.grams + smallAfter.gut.grams + wasteOf(out)).toBeCloseTo(eaten, 12);
    expect(bigAfter.gut.carbon + smallAfter.gut.carbon + out.waste.carbon).toBeCloseTo(eaten * FISH_COMPOSITION.carbon, 12);
    const outweighs = (fish: Fish): number => fishMass(fish) - eggMass('neon_tetra');
    expect(bigAfter.gut.grams / smallAfter.gut.grams).toBeCloseTo(outweighs(big) / outweighs(small), 8);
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

  it('turns over a share of every male’s buffer at his turnover, paced by τ, and none of a female’s', () => {
    const he = fathering(mkFish({ id: 'he', sex: 'male' }), 50);
    const she = holdingEggs(mkFish({ id: 'she' }), 0.5);
    const tank = withTank([he, she]);
    const out = breed(tank);
    const { tau } = speciesPace('guppy', tank.resources.temperature);
    const turned = he.budget.broodBuffer * hourlyDraw(DEFAULT_CONFIG.livestock.maleBufferTurnover * tau);
    expect(out.state.fish[0].budget.broodBuffer).toBeCloseTo(he.budget.broodBuffer - turned, 15);
    expect(out.state.fish[1].budget.broodBuffer).toBe(she.budget.broodBuffer);
    expect(out.burned).toBeCloseTo(turned, 15);
  });
});

describe('typed log events', () => {
  it('death logs carry a fish-died discriminator', () => {
    const state = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.fish = [mkFish({ health: 1 })];
      draft.resources.oxygen = 0;
    });
    const out = processLivestock(state, DEFAULT_CONFIG);
    expect(out.state.fish).toHaveLength(0);
    expect(events(out.state, 'fish-died')).toHaveLength(1);
  });
});
