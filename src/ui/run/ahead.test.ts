import { describe, it, expect } from 'vitest';
import { ofFood } from '../../simulation/tests/organics.js';
import { produce } from 'immer';
import {
  ALGAE_KINDS,
  bloomCoverage,
  createSimulation,
  dailyLightIntegral,
  processBodies,
  stockColony,
  tick,
  type Fish,
  type SimulationState,
} from '../../simulation/index.js';
import { runHour } from '../../simulation/tick.js';
import { deltaOf } from '../../simulation/tests/effects.js';
import { spawnsAt } from '../../simulation/systems/brood.js';
import { DEFAULT_CONFIG } from '../../simulation/config/index.js';
import { mapPools } from '../../simulation/resources/index.js';
import { holdingEggs } from '../../simulation/tests/fish.js';
import { readHourAhead } from './ahead.js';
import { colonised, stock, times } from '../../simulation/tests/stocking.js';
import { bloomAt } from '../../simulation/tests/blooms.js';
import { offshootStructure } from '../../simulation/plants/create-plant.js';

const config = DEFAULT_CONFIG;

function ripe(fish: Fish, eggs: number): void {
  fish.budget = holdingEggs(fish, eggs).budget;
}

/**
 * A planted tank, stocked, fed and recovering from a bad spell so every
 * organism is moving — but for a grown sword towering over the rest with a
 * full offshoot buffer, which buds, and a ripe female neon beside a ripe male,
 * who spawn.
 */
function recovering(): SimulationState {
  const stocked = stock(
    colonised(
      createSimulation({
        tankCapacity: 40,
        light: { enabled: true, par: 90, schedule: { startHour: 8, duration: 10 } },
        filter: { enabled: true, type: 'canister' },
        co2Generator: { enabled: true },
        substrate: { type: 'aqua_soil' },
      })
    ),
    { type: 'addPlant', species: 'amazon_sword', initialSize: 100 },
    ...times(2, { type: 'addPlant', species: 'java_fern', initialSize: 60 }),
    ...times(2, { type: 'addPlant', species: 'monte_carlo', initialSize: 40 }),
    ...times(6, { type: 'addFish', species: 'neon_tetra' })
  );
  return produce(stocked, (draft) => {
    for (const plant of draft.plants) plant.condition = 60;
    const sword = draft.plants[0];
    sword.condition = 100;
    sword.budget.offshootBuffer = 1.01 * offshootStructure(sword.species);
    for (const fish of draft.fish) fish.health = 70;
    Object.assign(draft.fish[0], { sex: 'female', health: 100 });
    ripe(draft.fish[0], spawnsAt('neon_tetra') - 0.1);
    draft.fish[1].sex = 'male';
    ripe(draft.fish[1], 20);
    for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 20);
    draft.resources.food = ofFood(1);
  });
}

/** Two neons over a clutch of their eggs that hatches on the next tick. */
function hatching(): SimulationState {
  const stocked = stock(createSimulation({ tankCapacity: 100 }), ...times(2, { type: 'addFish', species: 'neon_tetra' }));
  return produce(stocked, (draft) => {
    draft.clutches = [{ id: 'scattered', species: 'neon_tetra', eggs: 40, development: 0.9999 }];
  });
}

/** Every hour of a day, with the tick that hour runs. */
function day(): { state: SimulationState; next: SimulationState }[] {
  const hours = [];
  let state = recovering();
  for (let hour = 0; hour < 24; hour++) {
    const next = tick(state, config);
    hours.push({ state, next });
    state = next;
  }
  return hours;
}

const hours = day();

/** The bodies pass the next tick runs, and the grams it moves into a resource from a source. */
function bodiesOf(state: SimulationState): {
  bodies: ReturnType<typeof processBodies>;
  delta: (resource: string, source: string) => number;
} {
  const { livestock, bodies } = runHour(state, config);
  const delta = (resource: string, source: string): number =>
    [...livestock.effects, ...bodies.effects]
      .filter((e) => e.resource === resource && e.source === source)
      .reduce((sum, e) => sum + deltaOf(e), 0);
  return { bodies, delta };
}

describe('readHourAhead', () => {
  it('reads each plant exactly as the next tick runs it, at every hour of the day', () => {
    expect(hours.some(({ state, next }) => next.plants.length > state.plants.length)).toBe(true);

    for (const { state, next } of hours) {
      const ahead = readHourAhead(state, config);
      const after = state.plants.map((plant) => next.plants.find((p) => p.id === plant.id)!);

      expect(ahead.plants.map((plant) => plant.vitality.newCondition)).toEqual(
        after.map((plant) => plant.condition)
      );
      expect(ahead.plants.map((plant) => plant.buds)).toEqual(
        state.plants.map((plant) =>
          next.plants.some((p) => p.parentId === plant.id && !state.plants.some((q) => q.id === p.id))
        )
      );
    }
  });

  it('reads each plant starving exactly while its budget leaves upkeep unpaid', () => {
    const starved = produce(recovering(), (draft) => {
      draft.equipment.light.enabled = false;
      draft.resources.lightByHour.fill(0);
      for (const plant of draft.plants.slice(1)) plant.budget.reserve = 0;
    });
    const starving = [recovering(), starved].flatMap((state) =>
      readHourAhead(state, config).plants.map(({ vitality, fluxes }) => {
        const starvation = vitality.breakdown.stressors.find((s) => s.key === 'starvation')!;
        expect(starvation.amount > 0).toBe(fluxes.shortfall > 0);
        return fluxes.shortfall > 0;
      })
    );

    expect(starving).toContain(true);
    expect(starving).toContain(false);
  });

  it('reads the day of light the next tick leaves the tank on', () => {
    for (const { state, next } of hours) {
      expect(readHourAhead(state, config).dailyLight).toBe(
        dailyLightIntegral(next.resources.lightByHour)
      );
    }
  });

  it('reads each fish exactly as the next tick runs it, a spawn included, at every hour of the day', () => {
    expect(hours.some(({ state, next }) => next.clutches.length > state.clutches.length)).toBe(true);

    for (const { state, next } of hours) {
      const ahead = readHourAhead(state, config);
      const after = state.fish.map((fish) => next.fish.find((f) => f.id === fish.id)!);

      expect(ahead.fish.map((fish) => fish.vitality.newCondition)).toEqual(
        after.map((fish) => fish.health)
      );
      expect(ahead.fish.map(({ hour }) => hour.fish.budget.structure)).toEqual(after.map((fish) => fish.budget.structure));
      expect(ahead.fish.map(({ hour }) => hour.fish.budget.reserve)).toEqual(after.map((fish) => fish.budget.reserve));
    }
  });

  it('reads the deaths the next tick brings', () => {
    const dying = produce(recovering(), (draft) => {
      draft.equipment.light.enabled = false;
      draft.resources.lightByHour.fill(0);
      draft.resources.ammonia = 500 * draft.resources.water;
      Object.assign(draft.plants[1], { condition: 0.001, budget: { ...draft.plants[1].budget, reserve: 0, offshootBuffer: 0 } });
      for (const kind of ALGAE_KINDS) {
        Object.assign(draft.algae[kind], { condition: 0.001, budget: { ...draft.algae[kind].budget, reserve: 0 } });
      }
    });
    const ahead = readHourAhead(dying, config);
    const next = tick(dying, config);
    const gone = <T extends { id: string }>(before: T[], after: T[]): boolean[] =>
      before.map((o) => !after.some((a) => a.id === o.id));

    expect(gone(dying.plants, next.plants)).toContain(true);
    gone(dying.plants, next.plants).forEach((died, i) => died && expect(ahead.plants[i].vitality.newCondition).toBe(0));
    expect(next.logs.filter((log) => log.event === 'algae-died')).toHaveLength(ALGAE_KINDS.length);
  });

  it('reads the waste the fish pass, the ammonia they breathe out and the pools they leave to rot off the hour the plants and bloom leave them', () => {
    const fed = hours.map(({ state }) => readHourAhead(state, config));
    expect(fed.some((ahead) => ahead.livestockWaste.grams > 0 && ahead.gillAmmonia > 0 && ahead.rot.food.rotted.grams > 0)).toBe(true);

    const readsTheRot = (state: SimulationState, next: SimulationState): void => {
      const { rot } = readHourAhead(state, config);
      const { flora, livestock, bodies } = runHour(state, config);
      const landed = (pool: 'waste' | 'mulm'): number =>
        [flora, livestock, bodies]
          .flatMap(({ effects }) => effects.filter((effect) => effect.resource === pool))
          .reduce((sum, effect) => sum + deltaOf(effect), 0);
      const left = mapPools((pool) => rot[pool].met.grams - rot[pool].rotted.grams - rot[pool].settled.grams - rot[pool].trapped.grams);
      expect(next.resources.food.grams).toBeCloseTo(left.food, 12);
      expect(next.resources.waste.grams).toBeCloseTo(left.waste + landed('waste'), 12);
      expect(next.equipment.substrate.organicReserve.grams).toBeCloseTo(
        left.mulm + rot.food.settled.grams + rot.waste.settled.grams + landed('mulm'),
        12
      );
      expect(next.equipment.filter.debris.grams).toBeCloseTo(left.debris + rot.food.trapped.grams + rot.waste.trapped.grams, 12);
    };

    for (const { state, next } of hours) {
      const ahead = readHourAhead(state, config);
      const { bodies, delta } = bodiesOf(state);

      expect(ahead.livestockWaste.grams).toBeCloseTo(
        delta('waste', 'fish-metabolism') + delta('waste', 'dead-eggs') + delta('waste', 'fish-milt'),
        12
      );
      expect(ahead.gillAmmonia).toBeCloseTo(delta('ammonia', 'gill-excretion'), 12);
      expect(bodies.state.fish.length).toBeGreaterThan(0);
      readsTheRot(state, next);
    }

    const stifled = produce(hatching(), (draft) => {
      draft.resources.oxygen = 0.05;
      draft.resources.food = ofFood(1);
    });
    readsTheRot(stifled, tick(stifled, config));
  });

  it('reads the eggs a clutch loses as waste the same hour', () => {
    const state = produce(hatching(), (draft) => void (draft.resources.nitrite = 20 * draft.resources.water));
    const { bodies, delta } = bodiesOf(state);

    expect(delta('waste', 'dead-eggs')).toBeGreaterThan(0);
    expect(bodies.waste.grams).toBeCloseTo(delta('waste', 'dead-eggs'), 15);
    expect(readHourAhead(state, config).livestockWaste.grams).toBeCloseTo(
      delta('waste', 'fish-metabolism') + delta('waste', 'dead-eggs'),
      12
    );
  });

  it('reads the film as the colonies leave it', () => {
    const state = produce(recovering(), (draft) => void (draft.colonies = [stockColony('nerite', 30)]));
    const next = tick(state, config);
    expect(bloomCoverage(next, 'film')).toBeLessThan(bloomCoverage(runHour(state, config).planted, 'film'));
    expect(readHourAhead(state, config).algae.film.coverage).toBe(bloomCoverage(next, 'film'));
  });

  it('reads every bloom exactly as the next tick runs it, at every hour of the day', () => {
    for (const { state, next } of hours) {
      const ahead = readHourAhead(state, config);

      for (const kind of ALGAE_KINDS) {
        expect(ahead.algae[kind].condition).toBe(next.algae[kind].condition);
        expect(ahead.algae[kind].coverage).toBe(bloomCoverage(next, kind));
      }
    }
  });

  it('reads a livebearer as brooding in the hour she gives birth', () => {
    const stocked = stock(createSimulation({ tankCapacity: 100 }), ...times(2, { type: 'addFish', species: 'guppy' }));
    const due = produce(stocked, (draft) => {
      Object.assign(draft.fish[0], { sex: 'female', health: 100 });
      ripe(draft.fish[0], 10);
      Object.assign(draft.fish[1], { sex: 'male', health: 100 });
      ripe(draft.fish[1], 10);
      draft.clutches = [{ id: 'due', species: 'guppy', eggs: 10, development: 0.9999, motherId: draft.fish[0].id }];
    });
    const next = tick(due, config);

    expect(next.clutches.some((c) => c.motherId === due.fish[0].id && c.id !== 'due')).toBe(true);
    expect(readHourAhead(due, config).fish.map((fish) => fish.broods)).toEqual([true, true]);
  });
});
