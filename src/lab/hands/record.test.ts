import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../index.js';
import { KEEPER_HOUR, doChore, historyOf, type Chore, type ScheduleEntry } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import { SAMPLE_EVERY } from '../tank/sampling.js';
import { freshTank, handled } from '../tank/tank.js';
import type { HandId, LabTank } from '../terms.js';
import { BUSY as TANK, BUSY_ID as ID, fishOf, labWith, tankOf } from '../testing.js';
import { DEVICE_IDS, isRunning } from './devices.js';
import { HANDS } from './index.js';
import { dueIn, idle, lifeOf, live } from './keeping.js';
import { deedsOf, fittedTo, lastDone } from './record.js';

const HAND_IDS = Object.keys(HANDS) as HandId[];

describe('the record', () => {
  /** A tank fed every evening of the life it was grown by. */
  const { id: FED, life } = PRESETS.find((preset) => preset.life.some((entry) => entry.action.type === 'feed' && 'every' in entry && entry.every === 1 && !entry.until) && freshTank(preset.id).state.fish.length > 0)!;

  it('knows when the keeper last did a thing before the tank was opened', () => {
    const tank = freshTank(FED);
    const never = HAND_IDS.find((hand) => !life.some(({ action }) => action.type === hand) && !Object.keys(tank.state.equipment).includes(hand))!;
    expect(tank.state.tick - lastDone(FED, tank, 'feed')!).toBe(24 - KEEPER_HOUR);
    expect(lastDone(FED, tank, never)).toBeNull();
  });

  it('claims nothing of a chore that may have come round to nothing', () => {
    for (const { id } of PRESETS) for (const hand of ['topOff', 'scrubAlgae', 'trimPlants', 'removeBodies'] as const) expect(lastDone(id, freshTank(id), hand)).toBeNull();
  });

  it('does not go back to before the opening once its record no longer reaches it', () => {
    const tank = freshTank(FED);
    const later = { ...tank.state, tick: tank.state.tick + 70 * 24 };
    expect(lastDone(FED, { ...tank, state: later, history: historyOf(later, DEFAULT_CONFIG) }, 'feed')).toBeNull();
  });

  it('holds what a hand did beside what the keeper did, by the hour', async () => {
    const schedule: ScheduleEntry[] = [
      { every: 1, action: { type: 'waterChange', amount: 0.1 } },
      { every: 1, action: { type: 'switchOff', device: 'light' } },
    ];
    const lab = labWith({ ...freshTank(ID), keeper: { schedule } }, (by, untilTick) => Promise.resolve(live(by, { untilTick, sampleEvery: SAMPLE_EVERY })));
    const start = lab.getState().tanks[ID]!.state.tick;
    lab.getState().act(ID, { hand: 'heater', settings: { enabled: false, targetTemperature: 25, wattage: 150 } });
    await lab.getState().forward(ID, 1);
    const tank = lab.getState().tanks[ID]!;
    expect(deedsOf(tank)).toEqual([
      { tick: start, by: 'hand', hand: 'heater', title: 'Switch the heater off' },
      { tick: start + KEEPER_HOUR, by: 'keeper', hand: 'waterChange', title: 'Change water' },
      { tick: start + KEEPER_HOUR, by: 'keeper', hand: 'light', title: 'Switch the lamp off' },
    ]);
    expect(lastDone(ID, tank, 'heater')).toBe(start);
  });

  it('files a device the keeper switches off under that device', () => {
    for (const device of DEVICE_IDS) {
      if (device === 'lid') continue;
      const { equipment } = TANK.state;
      const state = { ...TANK.state, equipment: { ...equipment, [device]: { ...equipment[device], enabled: true } } };
      const { message } = doChore(state, { type: 'switchOff', device }, DEFAULT_CONFIG);
      const history = { ...TANK.history, chores: [{ tick: 0, type: 'switchOff' as const, message }] };
      expect(deedsOf({ history, done: [] })[0]!.hand).toBe(device);
    }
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
  for (const hand of HAND_IDS) if (hand !== 'size') expect(lastDone(ID, tank, hand)).toBeNull();
  for (const entry of tank.keeper.schedule) if ('every' in entry) expect(dueIn(entry, 0)).toBeGreaterThanOrEqual((entry.every - 1) * 24);
});
