import { describe, it, expect } from 'vitest';
import {
  applyAction,
  createHardscapeItem,
  createSimulation,
  floorCover,
  getDkh,
  isOvergrown,
  type Action,
  type SimulationState,
} from '../simulation/index.js';
import { KEEPER_HOUR, doChore, runForward, type Chore, type Device } from './index.js';

const act = (state: SimulationState, chore: Chore): SimulationState => doChore(state, chore).state;

const adding = (tank: SimulationState, count: number, action: Action): SimulationState =>
  Array.from({ length: count }, () => action).reduce((state, added) => applyAction(state, added).state, tank);

describe('a rescape', () => {
  it('sets every piece back fresh and uproots every other plant', () => {
    const items = [createHardscapeItem('rock', 'neutral_rock'), createHardscapeItem('wood', 'driftwood')];
    const tank = createSimulation({ tankCapacity: 75, hardscape: { items } }, 1);
    const filmed = { ...tank, resources: { ...tank.resources, surfaceComammox: 1000 } };
    const scaped = adding(filmed, 5, { type: 'addPlant', species: 'java_fern' });
    const after = act(scaped, { type: 'rescape' });

    expect(after.equipment.hardscape.items).toEqual(items);
    expect(after.plants.map(({ id }) => id)).toEqual([scaped.plants[1]!.id, scaped.plants[3]!.id]);
    expect(after.resources.surfaceComammox).toBeLessThan(scaped.resources.surfaceComammox);
  });
});

describe('a water change with water of another hardness', () => {
  const tank = createSimulation({ tankCapacity: 75, tapKh: 4 }, 1);

  it('mixes in the hardness it is given and leaves the tap as it was', () => {
    const { kh, water } = tank.resources;
    const after = act(tank, { type: 'waterChange', amount: 0.5, tapKh: 20 });

    expect(getDkh(after.resources.kh, after.resources.water)).toBeCloseTo((getDkh(kh, water) + 20) / 2, 10);
    expect(after.environment).toBe(tank.environment);
  });

  it('hands back the tank untouched, with the reason, when the engine refuses', () => {
    const refused = doChore(tank, { type: 'waterChange', amount: 0, tapKh: 20 });
    expect(refused.state).toBe(tank);
    expect(refused.message).toMatch(/water change/i);
  });

  it('refuses a hardness no water has', () => {
    for (const tapKh of [-5, NaN, Infinity]) {
      const { state, outcome } = doChore(tank, { type: 'waterChange', amount: 0.5, tapKh });
      expect([state, outcome]).toEqual([tank, 'refused']);
    }
  });
});

describe('a thinning', () => {
  const planted = (young: number): SimulationState => {
    const swords = adding(createSimulation({ tankCapacity: 75 }, 1), 2, { type: 'addPlant', species: 'amazon_sword' });
    const [shoot] = adding(swords, 1, { type: 'addPlant', species: 'anubias' }).plants.slice(-1);
    const shoots = Array.from({ length: young }, (_, i) => ({ ...shoot!, id: `shoot-${i}` }));
    return { ...swords, plants: [...shoots, ...swords.plants.map((sword) => ({ ...sword, age: 2000 }))] };
  };

  it('pulls the youngest plants, wherever they stand in the list, until the planting fits its floor', () => {
    const crowded = planted(40);
    expect(isOvergrown(crowded)).toBe(true);

    const { state: after, message } = doChore(crowded, { type: 'thinPlanting' });
    const kept = new Set(after.plants.map(({ id }) => id));
    const pulled = crowded.plants.filter(({ id }) => !kept.has(id));
    expect(floorCover(after.plants, after.tank.capacity)).toBeLessThanOrEqual(1);
    expect(pulled.every(({ age }) => age === 0)).toBe(true);
    expect(message).toContain(`${pulled.length} plant`);
    expect(isOvergrown({ ...after, plants: [...after.plants, pulled[0]!] })).toBe(true);
  });

  it('leaves a planting that fits alone', () => {
    const roomy = planted(1);
    expect(act(roomy, { type: 'thinPlanting' })).toBe(roomy);
  });

  it('is left to its own chore by a trim of one plant in a crowded tank', () => {
    const crowded = planted(40);
    const { id } = crowded.plants[0]!;
    expect(act(crowded, { type: 'trimPlants', targetSize: 30, plantId: id }).plants).toHaveLength(crowded.plants.length);
  });
});

describe('a switch-off', () => {
  it('is on the log as it goes off and as it comes back', () => {
    const tank = createSimulation({ tankCapacity: 75 }, 1);
    const { state } = runForward(tank, { keeper: { schedule: [{ on: 1, action: { type: 'switchOff', device: 'filter', hours: 3 } }] }, days: 2 });
    const switched = (tick: number, to: boolean): object => ({ tick, event: 'device-set', device: 'filter', changes: [{ setting: 'enabled', from: !to, to }] });
    expect(state.logs.filter(({ event }) => event === 'device-set')).toMatchObject([switched(KEEPER_HOUR, false), switched(KEEPER_HOUR + 3, true)]);
  });

  it('leaves the readings of the device already those of one that is off', () => {
    const lit = {
      ...createSimulation({
        tankCapacity: 75,
        filter: { enabled: true, type: 'canister' },
        light: { enabled: true, par: 60, schedule: { startHour: 0, duration: 24 } },
      }),
      tick: 36,
    };
    const readings: [Device, 'flow' | 'light'][] = [['filter', 'flow'], ['light', 'light']];
    for (const [device, reading] of readings) {
      expect(lit.resources[reading]).toBeGreaterThan(0);
      expect(act(lit, { type: 'switchOff', device }).resources[reading]).toBe(0);
    }
  });
});

describe('a chore that changes nothing', () => {
  const stocked = adding(createSimulation({ tankCapacity: 75 }, 1), 4, { type: 'addFish', species: 'neon_tetra' });
  const empty = createSimulation({ tankCapacity: 75 }, 1);
  const refused = (state: SimulationState, chore: Chore): boolean => {
    const result = doChore(state, chore);
    expect(result.state).toBe(state);
    expect(result.message.length).toBeGreaterThan(0);
    expect(result.outcome).not.toBe('done');
    return result.outcome === 'refused';
  };

  it('is refused for what it asks, whatever its type', () => {
    for (const much of [-1, 0, NaN]) {
      for (const chore of [{ type: 'feed', shareOfStock: much }, { type: 'feed', rations: much }, { type: 'feed', pinches: much }] as const) {
        expect(refused(stocked, chore)).toBe(true);
        expect(refused(empty, chore)).toBe(true);
      }
    }
    expect(refused(empty, { type: 'trimPlants', targetSize: 0 })).toBe(true);
    expect(refused(empty, { type: 'trimPlants', targetSize: 50, plantId: 'gone' })).toBe(true);
    expect(refused(empty, { type: 'setDevice', device: 'heater', settings: { wattage: -5 } })).toBe(true);
    expect(refused(empty, { type: 'setTap', settings: { tapKh: NaN } })).toBe(true);
    for (const hours of [0, -1, 2.5, NaN]) expect(refused(empty, { type: 'switchOff', device: 'filter', hours })).toBe(true);
  });

  it('is not refused for finding nothing to do', () => {
    const lamp = empty.equipment.light.schedule;
    const idle: Chore[] = [
      { type: 'feed', shareOfStock: 0.01 },
      { type: 'feed', rations: 1 },
      { type: 'feed', pinches: 1 },
      { type: 'trimPlants', targetSize: 85 },
      { type: 'thinPlanting' },
      { type: 'scrubAlgae' },
      { type: 'topOff' },
      { type: 'sellFry' },
      { type: 'rescape' },
      { type: 'setDevice', device: 'heater', settings: { targetTemperature: empty.equipment.heater.targetTemperature } },
      { type: 'setDevice', device: 'light', settings: { schedule: { duration: lamp.duration, startHour: lamp.startHour } } },
      { type: 'layBed', bed: empty.equipment.substrate.type },
      { type: 'removeBodies' },
      { type: 'resetHardscape' },
      { type: 'setRoom', settings: { roomTemperature: empty.environment.roomTemperature } },
      { type: 'switchOff', device: 'co2Generator', hours: 6 },
    ];
    expect(idle.filter((chore) => refused(empty, chore))).toEqual([]);
  });
});
