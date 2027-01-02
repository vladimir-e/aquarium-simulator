import { describe, it, expect } from 'vitest';
import { bloomAt } from '../tests/blooms.js';
import { applyAction } from './index';
import type { Action, ActionType } from './types';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { scheduledLightHistory, tankConditions } from '../hour/conditions.js';
import { tick } from '../hour/tick.js';
import { produce } from 'immer';
import { fishRecord } from '../tests/fish.js';
import { ofFood } from '../tests/organics.js';
import { stock } from '../tests/stocking.js';

describe('applyAction', () => {
  it('dispatches topOff action to correct handler', () => {
    const state = produce(
      createSimulation({ tankCapacity: 100 }),
      (draft) => {
        draft.resources.water = 80;
      }
    );

    const result = applyAction(state, { type: 'topOff' });

    expect(result.state.resources.water).toBe(100);
  });

  describe('what it says came of an act', () => {
    const bare = createSimulation({ tankCapacity: 100 }, 1);
    const lived = produce(
      stock(
        createSimulation({ tankCapacity: 100, substrate: { type: 'gravel' }, hardscape: { items: [{ id: 'rock', type: 'neutral_rock' }] } }, 1),
        { type: 'addPlant', species: 'java_fern', initialSize: 80 },
        { type: 'addColony', species: 'nerite', count: 2 }
      ),
      (draft) => {
        draft.resources.water = 80;
        draft.resources.carrion = ofFood(0.5);
        draft.algae.film = bloomAt(draft, 'film', 50);
        draft.fish.push(fishRecord({ id: 'fry', species: 'guppy', size: 20, sex: 'female' }));
      }
    );
    const plantId = lived.plants[0].id;
    const { targetTemperature } = bare.equipment.heater;
    const { roomTemperature, tapKh } = bare.environment;
    const wrong = <T>(value: unknown): T => value as T;

    /** Acts done to and refused by a tank lived in, and those a new, empty one finds nothing to do for. */
    const acts: { [T in ActionType]: Record<'done' | 'idle' | 'refused', Omit<Extract<Action, { type: T }>, 'type'>[]> } = {
      topOff: { done: [{}], idle: [{}], refused: [] },
      feed: { done: [{ amount: 1 }], idle: [], refused: [{ amount: 0 }] },
      scrubAlgae: { done: [{}], idle: [{}], refused: [] },
      waterChange: { done: [{ amount: 0.5 }], idle: [], refused: [{ amount: 2 }, { amount: 0.5, vacuum: 2 }, { amount: 0.5, tapKh: -1 }] },
      trimPlants: {
        done: [{ targetSize: 50 }, { targetSize: 50, plantId }],
        idle: [{ targetSize: 50 }, { targetSize: 50, familyId: 'gone' }],
        refused: [{ targetSize: 0 }, { targetSize: 50, plantId: 'gone' }],
      },
      addPlant: {
        done: [{ species: 'anubias' }],
        idle: [],
        refused: [{ species: 'anubias', initialSize: 0 }, { species: wrong('kelp') }, { species: wrong('toString') }],
      },
      removePlant: { done: [{ plantId }], idle: [], refused: [{ plantId: 'gone' }] },
      dose: { done: [{ amountMl: 1 }], idle: [], refused: [{ amountMl: 0 }, { amountMl: 1000 }] },
      doseAmmonia: { done: [{ ppm: 1 }], idle: [], refused: [{ ppm: 0 }] },
      rootTab: { done: [{ count: 1 }], idle: [], refused: [{ count: 0.5 }, { count: 1000 }] },
      filterClean: { done: [{ water: 'tank' }], idle: [], refused: [{ water: wrong('rain') }] },
      mediaSwap: { done: [{}], idle: [], refused: [{ share: 0 }] },
      addFish: {
        done: [{ species: 'guppy' }],
        idle: [],
        refused: [{ species: 'guppy', size: 1000 }, { species: 'guppy', sex: wrong('both') }, { species: wrong('kraken') }, { species: wrong('constructor') }],
      },
      removeFish: { done: [{ fishId: 'fry' }], idle: [], refused: [{ fishId: 'gone' }] },
      removeBodies: { done: [{}], idle: [{}], refused: [] },
      sellFry: { done: [{}], idle: [{}], refused: [] },
      addColony: { done: [{ species: 'nerite', count: 1 }], idle: [], refused: [{ species: 'nerite', count: 0 }, { species: wrong('toString'), count: 1 }] },
      removeColony: { done: [{ species: 'nerite' }], idle: [], refused: [{ species: 'nerite', share: 0 }, { species: wrong('toString') }] },
      setDevice: {
        done: [{ device: 'heater', settings: { targetTemperature: targetTemperature + 1 } }],
        idle: [{ device: 'heater', settings: { targetTemperature } }],
        refused: [{ device: 'heater', settings: { targetTemperature: NaN } }, { device: wrong('toString'), settings: {} }, wrong({ device: 'heater' })],
      },
      cutPower: {
        done: [{ device: 'filter', hours: 6 }],
        idle: [{ device: 'filter', hours: 0 }],
        refused: [{ device: 'filter', hours: -1 }, { device: 'filter', hours: 1.5 }, { device: 'filter', hours: NaN }, { device: 'airPump', hours: 6 }, { device: wrong('lid'), hours: 6 }, { device: wrong('toString'), hours: 6 }],
      },
      setRoom: { done: [{ settings: { roomTemperature: roomTemperature + 1 } }], idle: [{ settings: { roomTemperature } }], refused: [{ settings: { roomHumidity: 101 } }] },
      setTap: { done: [{ settings: { tapKh: tapKh + 1 } }], idle: [{ settings: { tapKh } }], refused: [{ settings: { tapGh: -1 } }] },
      placeHardscape: { done: [{ item: { id: 'wood', type: 'driftwood' } }], idle: [], refused: [{ item: { id: 'rock', type: 'driftwood' } }, wrong({})] },
      liftHardscape: { done: [{ id: 'rock' }], idle: [], refused: [{ id: 'gone' }] },
      resetHardscape: { done: [{}], idle: [{}], refused: [] },
      layBed: { done: [{ bed: 'sand' }], idle: [{ bed: 'none' }], refused: [{ bed: wrong('mud') }] },
      setLogLimit: { done: [{ limit: 10 }, { limit: null }], idle: [{ limit: bare.logLimit }], refused: [{ limit: -1 }, { limit: 1.5 }, { limit: Infinity }] },
    };

    it.each(Object.entries(acts))('%s hands back the very tank unless it was done', (type, cases) => {
      for (const outcome of ['done', 'idle', 'refused'] as const) {
        const state = outcome === 'idle' ? bare : lived;
        for (const asked of cases[outcome]) {
          const result = applyAction(state, { type, ...asked } as Action);
          expect(result.outcome, JSON.stringify(asked)).toBe(outcome);
          expect(result.state === state).toBe(outcome !== 'done');
          expect(result.message).not.toBe('');
          expect(result.logs.length > 0).toBe(outcome === 'done');
        }
      }
    });
  });

  describe('a number the tank could not recover from', () => {
    const tank = (): SimulationState => {
      const planted = applyAction(
        createSimulation({ tankCapacity: 100, substrate: { type: 'aqua_soil' } }),
        { type: 'addPlant', species: 'anubias' }
      ).state;
      return produce(planted, (draft) => {
        draft.algae.greenWater = bloomAt(draft, 'greenWater', 50);
        draft.algae.film = bloomAt(draft, 'film', 50);
      });
    };

    const carriers: Array<(value: number) => Action> = [
      (amountMl): Action => ({ type: 'dose', amountMl }),
      (amount): Action => ({ type: 'feed', amount }),
      (amount): Action => ({ type: 'waterChange', amount }),
      (targetSize): Action => ({ type: 'trimPlants', targetSize }),
      (initialSize): Action => ({ type: 'addPlant', species: 'anubias', initialSize }),
    ];

    for (const value of [NaN, Infinity, -Infinity]) {
      it(`is refused as ${value} by every action that takes one`, () => {
        const start = tank();
        for (const carry of carriers) {
          expect(applyAction(start, carry(value)).state).toBe(start);
        }
      });
    }
  });

  describe('the light a water change leaves', () => {
    const greenTank = (): SimulationState =>
      produce(
        createSimulation({
          tankCapacity: 100,
          light: { enabled: true, par: 100, schedule: { startHour: 0, duration: 24 } },
        }),
        (draft) => {
          draft.algae.greenWater = bloomAt(draft, 'greenWater', 60);
        }
      );
    const changed = (state: SimulationState): SimulationState =>
      applyAction(state, { type: 'waterChange', amount: 0.5 }).state;

    it('reads through the cleared water, and leaves the day the tank has lived to the tick', () => {
      const lit = tick(greenTank());
      const after = changed(lit);

      expect(tankConditions(after).light.floor.par).toBeGreaterThan(tankConditions(lit).light.floor.par);
      expect(after.lightByHour).toEqual(lit.lightByHour);
    });

    it('reads the day through the cleared water at hour zero, the tank having lived none', () => {
      const after = changed(greenTank());

      expect(after.lightByHour).toEqual(scheduledLightHistory(after));
      expect(tankConditions(after).light.floor.par).toBe(after.lightByHour[0]);
    });
  });

  it('dispatches sellFry action to correct handler', () => {
    const state = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.fish.push(fishRecord({ id: 'fry_1', species: 'guppy', size: 20, sex: 'female' }));
    });

    const result = applyAction(state, { type: 'sellFry' });

    expect(result.state.fish).toHaveLength(0);
    expect(result.message).toBe('Sold 1 fry');
  });
});
