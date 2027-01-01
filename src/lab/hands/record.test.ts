import { describe, expect, it } from 'vitest';
import { KEEPER_HOUR, SAMPLE_HOUR, dayOf, historyOf, runForward, type Chore, type ScheduleEntry } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import { freshTank } from '../grow/fresh.js';
import { handled } from '../tank/tank.js';
import type { HandId, LabTank } from '../terms.js';
import { BUSY as TANK, BUSY_ID as ID, fishOf, labWith, tankOf } from '../testing.js';
import { DEVICES, DEVICE_IDS, cutPower, isRunning } from './devices.js';
import { HANDS } from './index.js';
import { carryOn, dueIn, idle, lifeOf, live } from './keeping.js';
import { fittedTo } from './fitted.js';
import { deedsOf, lastDone } from './record.js';

const HAND_IDS = Object.keys(HANDS) as HandId[];

describe('the record', () => {
  /** A tank fed every evening of the life it was grown by. */
  const { id: FED, life } = PRESETS.find((preset) => preset.life.some((entry) => entry.action.type === 'feed' && 'every' in entry && entry.every === 1 && !entry.until) && freshTank(preset.id).state.fish.length > 0)!;

  it('knows when the keeper last did a thing before the tank was opened', () => {
    const tank = freshTank(FED);
    const never = HAND_IDS.find((hand) => !life.some(({ action }) => action.type === hand) && !Object.keys(tank.state.equipment).includes(hand))!;
    expect(tank.state.tick - lastDone(tank, 'feed')!).toBe(24 - KEEPER_HOUR + SAMPLE_HOUR);
    expect(lastDone(tank, never)).toBeNull();
  });

  it('claims nothing its record no longer reaches', () => {
    const tank = freshTank(FED);
    const later = { ...tank.state, tick: tank.state.tick + 70 * 24 };
    expect(lastDone({ ...tank, state: later, history: historyOf(later) }, 'feed')).toBeNull();
  });

  it('holds what a hand did beside what the keeper did, by the hour', async () => {
    const schedule: ScheduleEntry[] = [
      { every: 1, action: { type: 'waterChange', amount: 0.1 } },
      { every: 1, action: { type: 'setDevice', device: 'light', settings: { enabled: false } } },
    ];
    const lab = labWith({ ...freshTank(ID), keeper: { schedule } }, (by, untilTick) => Promise.resolve(carryOn(by, untilTick)));
    const start = lab.getState().tanks[ID]!.state.tick;
    lab.getState().act(ID, { hand: 'heater', settings: { enabled: false, targetTemperature: 25, wattage: 150 } });
    await lab.getState().forward(ID, 1);
    const tank = lab.getState().tanks[ID]!;
    expect(deedsOf(tank).filter(({ tick }) => tick >= start)).toEqual([
      { tick: start, by: 'hand', hand: 'heater', title: 'Switch the heater off' },
      { tick: start + KEEPER_HOUR - SAMPLE_HOUR, by: 'keeper', hand: 'waterChange', title: 'Change water' },
      { tick: start + KEEPER_HOUR - SAMPLE_HOUR, by: 'keeper', hand: 'light', title: 'Switch the lamp off' },
    ]);
    expect(lastDone(tank, 'heater')).toBe(start);
  });

  it('files a device the keeper cuts the power of under that device', () => {
    for (const device of DEVICE_IDS) {
      if (device === 'lid') continue;
      const { equipment } = TANK.state;
      const state = { ...TANK.state, equipment: { ...equipment, [device]: { ...equipment[device], enabled: true } } };
      const { history } = runForward(state, { keeper: { schedule: [{ on: dayOf(state.tick), action: { type: 'cutPower', device, hours: 1 } }] }, days: 1 });
      expect(deedsOf({ history, done: [] })[0]).toMatchObject({ hand: device, title: cutPower(DEVICES[device].name) });
    }
  });

  it('files what else a keeper can set or build under a name of its own', () => {
    const chores: Chore[] = [
      { type: 'setDevice', device: 'heater', settings: { targetTemperature: 21 } },
      { type: 'setDevice', device: 'filter', settings: { enabled: false } },
      { type: 'setRoom', settings: { roomTemperature: 15 } },
      { type: 'setTap', settings: { tapKh: 9 } },
      { type: 'layBed', bed: 'none' },
    ];
    const { history } = runForward(TANK.state, { keeper: { schedule: chores.map((action) => ({ every: 1, action })) }, days: 1 });
    const deeds = deedsOf({ history, done: [] });
    expect(deeds.map(({ hand }) => hand)).toEqual(['heater', 'filter', 'room', 'tap', 'bed']);
    expect(deeds.slice(0, 2).map(({ title }) => title)).toEqual(['Set the heater', 'Switch the filter off']);
  });

  it('tells a device switched off from one never fitted', () => {
    const tank = handled(TANK, { hand: 'filter', settings: { enabled: false, type: 'canister' } });
    expect(isRunning(tank.state, 'filter')).toBe(false);
    expect(fittedTo(ID, tank)).toContain('filter');
    const never = DEVICE_IDS.filter((device) => !isRunning(freshTank(ID).state, device) && !isRunning(TANK.state, device));
    expect(fittedTo(ID, tank).filter((device) => never.includes(device))).toEqual([]);
  });
});

describe('the keeper', () => {
  it('leaves a chore alone while it is taken over, and has it back after', () => {
    const lab = labWith(TANK);
    const [{ action: { type: chore } }] = TANK.keeper.schedule as [ScheduleEntry];
    const types = (): string[] => lifeOf(lab.getState().tanks[ID]!).keeper.schedule.map(({ action }) => action.type);
    lab.getState().takeOver(ID, chore, true);
    expect(types()).not.toContain(chore);
    lab.getState().takeOver(ID, chore, false);
    expect(types()).toContain(chore);
  });

  it('says when a chore next comes round', () => {
    const chore = { action: { type: 'topOff' as const }, every: 7, from: 3 };
    expect(dueIn(chore, 0, 19)).toBe(2 * 24 + 19);
    expect(dueIn(chore, 2 * 24 + 20, 19)).toBe(7 * 24 - 1);
    expect(dueIn({ action: chore.action, on: 2 }, 100, 19)).toBeNull();
  });

  const chores: Chore[] = [
    { type: 'feed', amount: 0.1 },
    { type: 'dose', amountMl: 1 },
    { type: 'filterClean', water: 'tank' },
    { type: 'waterChange', amount: 0.1 },
  ];
  const keeper = { schedule: chores.map((action) => ({ every: 1, action })) };
  const empty = tankOf({ filter: { enabled: false } });

  it('feeds nobody, doses no plants and rinses no filter where there are none', () => {
    const { history, state } = live({ state: empty, keeper }, { untilTick: empty.tick + 48 });
    expect(new Set(history.chores.map(({ type }) => type))).toEqual(new Set(['waterChange']));
    expect(history.refusals).toEqual([]);
    expect(state.resources.food.grams).toBe(0);
    expect(chores.map((chore) => idle(chore, empty))).toEqual(['nobody to feed', 'no plants', 'no filter', null]);
  });

  it('takes them up again once there are', () => {
    const lived = tankOf({ filter: { enabled: true } }, ...fishOf(2, 'neon_tetra'), { type: 'addPlant', species: 'anubias', initialSize: 40 });
    const { history } = live({ state: lived, keeper }, { untilTick: lived.tick + 24 });
    expect(history.chores.map(({ type }) => type)).toEqual(chores.map(({ type }) => type));
  });

  it('lives one life however it is cut into beats', () => {
    const { keeper: by, state } = freshTank(ID);
    const straight = live({ state, keeper: by }, { untilTick: state.tick + 72 });
    let beaten: LabTank['state'] = state;
    while (beaten.tick < straight.state.tick) beaten = live({ state: beaten, keeper: by }, { untilTick: Math.min(beaten.tick + 5, straight.state.tick) }).state;
    expect(beaten).toEqual(straight.state);
  });
});

it('a tank started over at another size claims nothing of the one before it, and its keeper waits a full round', () => {
  const lab = labWith(TANK);
  lab.getState().act(ID, { hand: 'size', settings: { gallons: 75 } });
  const tank = lab.getState().tanks[ID]!;
  for (const hand of HAND_IDS) if (hand !== 'size') expect(lastDone(tank, hand)).toBeNull();
  for (const entry of tank.keeper.schedule) if ('every' in entry) expect(dueIn(entry, 0)).toBeGreaterThanOrEqual((entry.every - 1) * 24);
});
