import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { tankConditions } from '../conditions.js';
import { burnEffects, excretionEffects } from './release.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { TOXINS, type Toxin } from './toxins.js';
import { produce } from 'immer';
import type { Fish } from '../state.js';
import { animalOxygenPace, burn, excrete, fishPace, fishPaceIn } from '../systems/metabolism.js';
import type { Cause } from '../core/causes.js';
import { portion, sumOrganics } from '../core/organics.js';
import { getPpm } from '../resources/index.js';
import { FISH_COMPOSITION } from '../systems/fish-body.js';
import { ofFood } from '../tests/organics.js';
import { carrying, fishRecord, saturated } from '../tests/fish.js';
import { livestockHour } from '../tests/livestock.js';
import { animalWater, waterStressors } from '../systems/animal-health.js';
import { fishHardiness } from './tolerance.js';
import { FISH_SPECIES_DATA, speciesPace } from './species.js';
import { loadFish, waterToxins } from '../systems/toxicokinetics.js';
import type { VitalityResult } from '../systems/vitality.js';
import { calculateO2Saturation } from '../core/gases.js';

function makeFish(overrides: Partial<Fish> & { size?: number } = {}): Fish {
  return fishRecord({ gut: ofFood(0.001), ...overrides });
}

function makeState(fish: Fish[] = []): SimulationState {
  const state = createSimulation({ tankCapacity: 100 });
  return produce(state, (draft) => {
    draft.fish = fish;
    draft.resources.food = ofFood(5);
    draft.resources.oxygen = 8.0;
  });
}

const effectOf = (result: ReturnType<typeof livestockHour>, resource: string, cause?: Cause): number =>
  result.effects
    .filter((e) => e.resource === resource && (cause === undefined || e.cause === cause))
    .reduce((sum, e) => sum + deltaOf(e), 0);

describe('the livestock’s hour', () => {
  it('returns unchanged state when no fish', () => {
    const state = makeState();
    const result = livestockHour(state);

    expect(result.state.fish).toHaveLength(0);
    expect(result.effects).toHaveLength(0);
  });

  it('paces every fish on its species and the tank’s water', () => {
    const state = makeState([makeFish({ species: 'guppy' }), makeFish({ species: 'angelfish' })]);
    const omega = animalOxygenPace(state.resources.oxygen, calculateO2Saturation(state.resources.temperature));
    for (const fish of state.fish) {
      expect(fishPaceIn(fish, state, tankConditions(state))).toEqual({ ...fishPace(fish, state.resources.temperature), omega });
    }
  });

  it('eats, passes its feces as waste, excretes its meals’ excess and burns what its budget burned', () => {
    const result = livestockHour(makeState([makeFish({ id: 'a' }), makeFish({ id: 'b', size: 40 })]));
    const hours = result.fish.map(({ hour }) => hour);
    const feces = sumOrganics(...hours.map((hour) => hour.feces));

    expect(effectOf(result, 'food')).toBeLessThan(0);
    expect(result.effects.find((e) => e.resource === 'waste' && e.cause === 'fish-metabolism')?.delta).toEqual(feces);
    expect(feces.grams).toBeGreaterThan(0);
    const { water } = makeState().resources;
    const burnt = burn(hours[0].burned + hours[1].burned, FISH_COMPOSITION);
    const excreted = excrete(sumOrganics(...hours.map((hour) => hour.excreted)));
    const oxygenBy = (cause: Cause): number => effectOf(result, 'oxygen', cause);
    expect(oxygenBy('fish-respiration')).toBeCloseTo(-getPpm(burnt.oxygen, water), 15);
    expect(oxygenBy('fish-digestion')).toBeCloseTo(-getPpm(excreted.oxygen, water), 15);
    expect(effectOf(result, 'oxygen')).toBeCloseTo(-getPpm(burnt.oxygen + excreted.oxygen, water), 15);
    expect(effectOf(result, 'co2')).toBeCloseTo(getPpm(burnt.co2 + excreted.co2, water), 15);
    expect(effectOf(result, 'ammonia')).toBeCloseTo(burnt.ammonia + excreted.ammonia, 15);
    expect(effectOf(result, 'ammonia', 'gill-excretion')).toBeCloseTo(burnt.ammonia + excreted.ammonia, 15);
  });

  it('turns a burn or a meal’s excess into gill ammonia, minerals, an oxygen draw and CO2', () => {
    for (const effects of [
      burnEffects(0.01, 100, 'fish-respiration', 'fish'),
      excretionEffects(portion(FISH_COMPOSITION, 0.01), 100, 'fish-respiration', 'fish'),
    ]) {
      expect(effects.map((e) => e.resource)).toEqual(
        expect.arrayContaining(['ammonia', 'kh', 'phosphate', 'potassium', 'iron', 'oxygen', 'co2'])
      );
    }
  });

  it('returns an hour and a vitality per fish handed in, the dead included', () => {
    const state = produce(makeState([makeFish({ id: 'f1' }), makeFish({ id: 'f2', health: 1 })]), (draft) => {
      draft.resources.oxygen = 0;
    });
    const result = livestockHour(state);

    expect(result.fish.map(({ hour }) => hour.fish.id)).toEqual(['f1', 'f2']);
    expect(result.fish[1].vitality.newCondition).toBe(0);
    expect(result.state.fish.map((fish) => [fish.id, fish.health])).toEqual([['f1', result.fish[0].vitality.newCondition]]);
  });

  it("moves each fish's gut, budget and age on", () => {
    const fish = makeFish({ age: 100 });
    const result = livestockHour(makeState([fish]));

    expect(result.state.fish[0].age).toBe(101);
    expect(result.state.fish[0].gut.grams).toBeGreaterThan(fish.gut.grams);
    expect(result.state.fish[0].budget).not.toEqual(fish.budget);
  });

  it('removes dead fish, logs the death and leaves their bodies', () => {
    const state = produce(makeState([makeFish({ health: 1 })]), (draft) => {
      draft.resources.oxygen = 0;
    });
    const result = livestockHour(state);

    expect(result.state.fish).toHaveLength(0);
    expect(result.state.logs.filter((l) => l.event === 'fish-died')).toHaveLength(1);
    expect(effectOf(result, 'carrion', 'fish-death')).toBeGreaterThan(0);
  });
});

describe('toxin loads', () => {
  const spiked = (state: SimulationState): SimulationState =>
    produce(state, (draft) => {
      draft.resources.ammonia = 2000 * draft.resources.water;
      draft.resources.nitrite = 20 * draft.resources.water;
      draft.resources.nitrate = 2000 * draft.resources.water;
      draft.resources.co2 = 200;
    });
  const charge = (vitality: VitalityResult, toxin: Toxin): number =>
    vitality.breakdown.stressors.find((factor) => factor.key === toxin)!.amount;
  const stepped = (state: SimulationState): Fish[] => {
    const levels = waterToxins(state.resources);
    return state.fish.map((fish) =>
      loadFish(fish, levels, speciesPace(fish.species, state.resources.temperature).tau)
    );
  };

  it('loads every fish on the hour’s water first: its hour, its health and the survivors carry the load', () => {
    const state = spiked(makeState([makeFish({ id: 'a' }), makeFish({ id: 'b', size: 30 })]));
    const loaded = stepped(state);
    const result = livestockHour(state);

    expect(result.fish.map(({ hour }) => hour.fish.load)).toEqual(loaded.map((fish) => fish.load));
    expect(result.state.fish.map((fish) => fish.load)).toEqual(loaded.map((fish) => fish.load));
    const { resources } = state;
    loaded.forEach((fish, i) => {
      const read = waterStressors(FISH_SPECIES_DATA[fish.species], fishHardiness(fish), fish.load, animalWater(resources));
      for (const toxin of TOXINS) {
        expect(charge(result.fish[i].vitality, toxin)).toBe(read.find((factor) => factor.key === toxin)!.amount);
      }
    });
  });

  it('paces every fish on the load the hour steps it to, so its budget runs on that stress', () => {
    const state = carrying(makeState([makeFish({ id: 'a' }), makeFish({ id: 'b', size: 30 })]), {
      ammonia: 0.5,
      nitrite: 10,
      nitrate: 500,
      co2: 60,
    });
    const loaded = stepped(state);
    const paces = livestockHour(state).fish.map(({ hour }) => hour.pace);

    expect(paces).toEqual(loaded.map((fish) => fishPaceIn(fish, state, tankConditions(state))));
    for (const pace of paces) expect(pace.stress.assimilation).toBeLessThan(1);
  });

  it('harms less in the first hour of a spike than the water read straight would', () => {
    const state = spiked(makeState([makeFish()]));
    const fresh = livestockHour(state).fish[0].vitality;
    const steeped = livestockHour(saturated(state)).fish[0].vitality;
    for (const toxin of TOXINS) expect(charge(fresh, toxin)).toBeLessThan(charge(steeped, toxin));
  });

  it('keeps harming once the water clears, less each hour as the load clears', () => {
    const state = carrying(makeState([makeFish()]), { ammonia: 1, nitrite: 20, nitrate: 2000, co2: 200 });
    const first = livestockHour(state);
    const second = livestockHour(first.state);
    for (const toxin of TOXINS) {
      expect(charge(first.fish[0].vitality, toxin)).toBeGreaterThan(0);
      expect(charge(second.fish[0].vitality, toxin)).toBeLessThan(charge(first.fish[0].vitality, toxin));
    }
  });
});
