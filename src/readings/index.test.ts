import { describe, it, expect } from 'vitest';
import {
  NO_ORGANICS,
  applyAction,
  createSimulation,
  freeAmmoniaPpm,
  getMassFromPpm,
  tick,
  type Organics,
  type SimulationState,
} from '../simulation/index.js';
import { READINGS, READING_IDS } from './index.js';
const empty = createSimulation({ tankCapacity: 60 }, 1);
const stocked = applyAction(empty, { type: 'addFish', species: 'neon_tetra' }).state;

describe('a reading', () => {
  it('reads total ammonia and the free part of it apart, both by the litre', () => {
    const { water } = empty.resources;
    const fouled = { ...empty, resources: { ...empty.resources, ammonia: getMassFromPpm(2, water) } };
    expect(READINGS.tan.read(fouled)).toBeCloseTo(2, 10);
    expect(READINGS.nh3.read(fouled)).toBe(freeAmmoniaPpm(fouled.resources));
    expect(READINGS.nh3.read(fouled)).toBeLessThan(READINGS.tan.read(fouled)!);
  });

  it('counts the plants that died, and not those pulled or cut back', () => {
    const planted = applyAction(applyAction(empty, { type: 'addPlant', species: 'anubias' }).state, { type: 'addPlant', species: 'java_fern' }).state;
    const pulled = applyAction(planted, { type: 'removePlant', plantId: planted.plants[0]!.id }).state;
    const cut = applyAction(pulled, { type: 'trimPlants', targetSize: 20 }).state;
    expect([READINGS.plants.read(cut), READINGS.plants_died.read(cut)]).toEqual([1, 0]);

    const dying = { ...cut, plants: cut.plants.map((plant) => ({ ...plant, condition: 0, budget: { ...plant.budget, reserve: 0 } })) };
    const after = tick(dying);
    expect([READINGS.plants.read(after), READINGS.plants_died.read(after)]).toEqual([0, 1]);
  });

  it('counts the dead the same once the log is cut, and off a tank saved and opened again', () => {
    const doomed = ({ fish, plants, ...state }: SimulationState): SimulationState => ({
      ...state,
      fish: fish.map((each) => ({ ...each, health: 0 })),
      plants: plants.map((plant) => ({ ...plant, condition: 0, budget: { ...plant.budget, reserve: 0 } })),
      resources: { ...state.resources, oxygen: 0, ammonia: 1e6 },
    });
    const planted = Array.from({ length: 12 }, () => 0).reduce((state) => applyAction(state, { type: 'addPlant', species: 'java_fern' }).state, stocked);
    const after = tick(doomed(planted));
    const died = (state: SimulationState): number[] => [READINGS.plants_died.read(state), READINGS.animals_died.read(state)];
    expect(died(after)).toEqual([planted.plants.length, 1]);
    expect(after.logs.length).toBeGreaterThan(10);
    expect(died({ ...after, logs: after.logs.slice(-10) })).toEqual(died(after));
    expect(died(JSON.parse(JSON.stringify(after)) as SimulationState)).toEqual(died(after));
  });

  it('reads as rotting the food, waste, mulm and filter debris, not the bodies nor what the bed has bound', () => {
    const { resources, equipment } = empty;
    const grams = (amount: number): Organics => ({ ...NO_ORGANICS, grams: amount });
    const littered: SimulationState = {
      ...empty,
      resources: { ...resources, food: grams(1), waste: grams(2), carrion: grams(100) },
      equipment: {
        ...equipment,
        substrate: {
          ...equipment.substrate,
          type: 'gravel',
          organicReserve: grams(4),
          hardness: 100,
          nutrients: { ...equipment.substrate.nutrients, phosphate: 100, iron: 100 },
        },
        filter: { ...equipment.filter, debris: grams(8) },
      },
    };
    expect(READINGS.rotting.read(littered)).toBe(15);
  });

  it('counts fry among the fish', () => {
    const [mother] = stocked.fish;
    const fry = { ...mother!, id: 'fry', budget: { ...mother!.budget, structure: mother!.budget.structure / 1000, maturity: 0 } };
    const spawned = { ...stocked, fish: [...stocked.fish, fry] };
    expect([READINGS.fish.read(spawned), READINGS.fry.read(spawned)]).toEqual([2, 1]);
  });

  it('is null where the tank has nothing to read it off', () => {
    for (const id of ['plant_cond', 'cover', 'fish_health', 'cherry_shrimp_mass'] as const) {
      expect(READINGS[id].read(empty)).toBeNull();
    }
  });

  it('is null for everything of the water in a dry tank, and for nothing else it read when wet', () => {
    const dry = { ...empty, resources: { ...empty.resources, water: 0 } };
    const lost = READING_IDS.filter((id) => READINGS[id].read(empty) !== null && READINGS[id].read(dry) === null);
    expect(lost).toEqual(['nh3', 'tan', 'no2', 'no3', 'po4', 'k', 'fe', 'o2', 'co2', 'ph', 'kh', 'gh']);
  });
});
