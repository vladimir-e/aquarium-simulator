import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createSimulation,
  fishMass,
  fishParams,
  totalFishMass,
  wellFed,
  type FishSpecies,
  type SimulationState,
} from '../simulation/index.js';
import { KEEPER_HOUR, dayRation, doChore, runForward, type Chore, type Schedule } from './index.js';

const holding = (...species: FishSpecies[]): SimulationState =>
  species.reduce((state, each) => applyAction(state, { type: 'addFish', species: each, sex: 'male' }).state, createSimulation({ tankCapacity: 200, heater: { enabled: false } }, 1));

const weighed = (tank: SimulationState): number => dayRation(tank);
const share = (tank: SimulationState): number => weighed(tank) / totalFishMass(tank.fish);
const at = (tank: SimulationState, temperature: number): SimulationState => ({ ...tank, resources: { ...tank.resources, temperature } });

describe('a day’s ration', () => {
  it('is a bigger share of a small fish than of a big one, though the big one eats more', () => {
    const [neon, angelfish] = [holding('neon_tetra'), holding('angelfish')];
    expect(share(neon)).toBeGreaterThan(share(angelfish));
    expect(weighed(neon)).toBeLessThan(weighed(angelfish));
  });

  it('is each fish’s own, added up', () => {
    const both = holding('neon_tetra', 'angelfish');
    expect(weighed(both)).toBeCloseTo(both.fish.reduce((grams, one) => grams + weighed({ ...both, fish: [one] }), 0), 12);
    expect(weighed({ ...both, fish: [] })).toBe(0);
  });

  it('is more in warmer water, where a fish takes up more', () => {
    const neon = holding('neon_tetra');
    expect(weighed(at(neon, 27))).toBeGreaterThan(1.2 * weighed(at(neon, 22)));
  });

  it('is weighed for the water the heater holds, not for the chill of a water change', () => {
    const heated = applyAction(
      createSimulation({ tankCapacity: 200, initialTemperature: 25, heater: { enabled: true, targetTemperature: 25 } }, 1),
      { type: 'addFish', species: 'neon_tetra' }
    ).state;
    expect(weighed(at(heated, 21))).toBe(weighed(heated));
    expect(weighed(at(heated, 27))).toBeGreaterThan(weighed(heated));
  });

  it('is weighed for the water as it cools while the heater is out, and as ever for the chores of the hour its power is back', () => {
    const heated = { ...createSimulation({ tankCapacity: 40, initialTemperature: 25, roomTemperature: 15, heater: { enabled: true, targetTemperature: 25 } }, 1), tick: KEEPER_HOUR };
    const tank = applyAction(heated, { type: 'addFish', species: 'guppy' }).state;
    const fedAfter = (hours: number, ...schedule: Schedule): number =>
      runForward(tank, { keeper: { schedule: [...schedule, { on: hours / 24 + 1, action: { type: 'feed', rations: 1 } }] }, untilTick: KEEPER_HOUR + hours + 1 }).history.tallies.foodFedG;
    const out: Schedule[number] = { on: 1, action: { type: 'cutPower', device: 'heater', hours: 48 } };
    const off: Schedule[number] = { on: 1, action: { type: 'setDevice', device: 'heater', settings: { enabled: false } } };
    const on: Schedule[number] = { on: 3, action: { type: 'setDevice', device: 'heater', settings: { enabled: true } } };
    expect(fedAfter(24, out)).toBe(fedAfter(24, off));
    expect(fedAfter(24, out)).toBeLessThan(0.8 * fedAfter(24));
    expect(fedAfter(48, out)).toBe(fedAfter(48, off, on));
    expect(fedAfter(48, out)).toBeGreaterThan(1.2 * fedAfter(48, off));
  });

  it.each(['neon_tetra', 'guppy', 'betta', 'corydoras', 'angelfish'] as const)('is eaten by a %s, which keeps its weight and its reserve on it', (species) => {
    const water = createSimulation(
      { tankCapacity: 200, initialTemperature: 26, roomTemperature: 26, filter: { enabled: true, type: 'canister' } },
      1
    );
    const tank = applyAction(water, { type: 'addFish', species, sex: 'male' }).state;
    const fed = runForward(tank, {
      keeper: { schedule: [{ every: 1, action: { type: 'feed', rations: 1 } }, { every: 3, action: { type: 'waterChange', amount: 0.5 } }, { every: 1, action: { type: 'topOff' } }] },
      days: 60,
    }).state;
    expect(fishMass(fed.fish[0]!)).toBeGreaterThan(0.95 * fishMass(tank.fish[0]!));
    expect(wellFed(fed.fish[0]!.budget, fishParams(fed.fish[0]!))).toBeGreaterThan(0.8);
    expect(fed.resources.food.grams).toBeLessThan(dayRation(fed) / 2);
  });

  it('is fed as many times over as the chore says, and a pinch is more of it than the fish can eat', () => {
    const tank = holding('neon_tetra', 'corydoras');
    const fed = (chore: Chore): number => doChore(tank, chore).state.resources.food.grams;
    const [ration, pinch] = [fed({ type: 'feed', rations: 1 }), fed({ type: 'feed', pinches: 1 })];
    expect(ration).toBeCloseTo(weighed(tank), 12);
    expect(fed({ type: 'feed', rations: 3 })).toBeCloseTo(3 * ration, 12);
    expect(pinch).toBeGreaterThan(ration);
    expect(fed({ type: 'feed', pinches: 3 })).toBeCloseTo(3 * pinch, 12);
  });
});
