import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { DEFAULT_CONFIG, FISH_SPECIES_DATA, applyAction, bloomCoverage, frySize, type Action, type SimulationState } from '../../index.js';
import { KEEPER_HOUR, runForward, type ScheduleEntry } from '../../keeper/index.js';
import { PRESETS, type PresetId } from '../../presets/index.js';
import { createLab, type Lab } from '../tank/lab.js';
import { freshTank, type LabTank } from '../tank/tank.js';
import { fishOf, tankOf } from '../testing.js';
import { DEVICE_IDS, isRunning } from './devices.js';
import { HOURS_AHEAD, forecast } from './forecast.js';
import { GAUGES, GAUGE_IDS, edgesOf, readAll, say, sayWithUnit } from './gauges.js';
import type { Control } from './hand.js';
import { DAILY_VERBS, HANDS, MORE_VERBS, reached, type HandId, type Reach } from './index.js';
import { leadFor } from './lead.js';
import { atWork, deedsOf, dueIn, fittedTo, lastDone } from './record.js';
import { outcome, verdict } from './verdict.js';

const ID: PresetId = 'overcrowded';

const actions = (state: SimulationState, ...list: Action[]): SimulationState =>
  list.reduce((next, action) => applyAction(next, action, DEFAULT_CONFIG).state, state);

/** A tank with something in it for every verb: fry, a body, film on the glass, room on the floor, a slipped waterline. */
function busy(): LabTank {
  const tank = freshTank(ID);
  const { state } = tank;
  const { film } = state.algae;
  const thicker = 40 / bloomCoverage(state, 'film');
  const grown = {
    ...state,
    resources: { ...state.resources, water: state.resources.water * 0.93, carrion: { ...state.equipment.substrate.organicReserve } },
    algae: { ...state.algae, film: { ...film, budget: { ...film.budget, structure: film.budget.structure * thicker } } },
  };
  return {
    ...tank,
    state: actions(
      grown,
      { type: 'addFish', species: 'guppy', size: frySize('guppy') + 1 },
      { type: 'addPlant', species: 'java_fern', initialSize: 95 },
      { type: 'addPlant', species: 'anubias', initialSize: 90 },
      { type: 'addColony', species: 'nerite', count: 8 }
    ),
  };
}

function labWith(tank: LabTank): StoreApi<Lab> {
  const never = new Promise<never>(() => {});
  return createLab(() => never, () => {}, { load: () => Promise.resolve({}), keep: vi.fn(), forget: vi.fn() }, { [ID]: tank });
}

const optionsOf = (control: Control<object>): object[] => {
  if (control.kind === 'pick') return control.options.map(({ to }) => to);
  const middle = control.min + Math.round((control.max - control.min) / 2 / ('step' in control ? control.step : 1)) * ('step' in control ? control.step : 1);
  return [control.min, middle, control.max].map(control.to);
};

/** Every way one control at a time sets a hand, from how it opens. */
function ways(hand: HandId, tank: LabTank): object[] {
  const start = HANDS[hand].start(tank.state, tank.keeper);
  if (typeof start === 'string') throw new Error(`${hand} has nothing to do: ${start}`);
  return [start, ...HANDS[hand].controls(start, tank.state).flatMap(optionsOf)];
}

const TANK = busy();
const HAND_IDS = Object.keys(HANDS) as HandId[];
const VERBS = HAND_IDS.filter((hand) => !(DEVICE_IDS as string[]).includes(hand));

describe('what a hand can do', () => {
  const source = readFileSync('src/simulation/actions/types.ts', 'utf8');
  const acts = [...source.matchAll(/^ {2}type: '(\w+)';/gm)].map(([, type]) => type!);

  it('offers every act the engine has', () => {
    expect(acts.length).toBeGreaterThan(15);
    expect(VERBS).toEqual(expect.arrayContaining(acts));
  });

  it('has every verb on the panel or a tap behind it', () => {
    const inSight = ['waterChange', ...DAILY_VERBS, ...MORE_VERBS.flatMap(({ verbs }) => verbs)];
    expect([...inSight].sort()).toEqual([...VERBS].sort());
  });

  it('offers everything the engine fits to a tank', () => {
    expect([...DEVICE_IDS, 'hardscape', 'substrate'].sort()).toEqual(Object.keys(TANK.state.equipment).sort());
  });

  const ENGINES_OWN = ['isOn', 'debris', 'septic', 'dosedToday'];

  it.each(DEVICE_IDS)('sets everything there is to set on the %s', (device) => {
    const before = TANK.state.equipment[device] as object;
    const moved = new Set(
      ways(device, TANK).flatMap((settings) => {
        const after = reached(TANK.state, { hand: device, settings }).equipment[device] as unknown as Record<string, unknown>;
        return Object.entries(before).flatMap(([key, was]) => (JSON.stringify(after[key]) === JSON.stringify(was) ? [] : [key]));
      })
    );
    const settable = Object.keys(before).filter((key) => !ENGINES_OWN.includes(key));
    expect([...moved].filter((key) => !ENGINES_OWN.includes(key)).sort()).toEqual(settable.sort());
  });
});

describe('a hand laid on a tank', () => {
  it.each(HAND_IDS)('%s leaves the tank it showed, however it is set', (hand) => {
    let changed = 0;
    for (const settings of ways(hand, TANK)) {
      const reach: Reach = { hand, settings };
      const shown = reached(TANK.state, reach);
      const lab = labWith(TANK);
      const took = lab.getState().act(ID, reach);
      const tank = lab.getState().tanks[ID]!;
      expect(took).toBe(shown !== TANK.state);
      if (!took) {
        expect(tank).toBe(TANK);
        expect(HANDS[hand].refusal?.(TANK.state, settings)).toBeTruthy();
        continue;
      }
      changed++;
      expect(tank.state).toEqual(shown);
      expect(readAll(tank.state)).toEqual(readAll(shown));
      expect(tank.done.at(-1)).toEqual({ tick: shown.tick, hand, settings, title: HANDS[hand].title(settings, TANK.state) });
    }
    expect(changed).toBeGreaterThan(0);
  });

  it.each(HAND_IDS)('%s moves a figure it lists, the hour it is done or in the two days after', (hand) => {
    const keeper = atWork(TANK);
    const left = forecast(TANK.state, keeper);
    const moved = ways(hand, TANK).some((settings) => {
      const after = reached(TANK.state, { hand, settings });
      if (after === TANK.state) return false;
      if (HANDS[hand].moves.some((id) => say(id, GAUGES[id].read(after)) !== say(id, GAUGES[id].read(TANK.state)))) return true;
      const done = forecast(after, keeper);
      return HANDS[hand].moves.some((id) => done[id].some((value, hour) => say(id, value) !== say(id, left[id][hour])));
    });
    expect(moved).toBe(true);
  });

  it('is run on into the days the tank then lives', () => {
    const reach: Reach = { hand: 'waterChange', settings: { share: 0.5, vacuum: 0 } };
    const after = reached(TANK.state, reach);
    const seen = forecast(after, atWork(TANK));
    const lived = runForward(after, { keeper: atWork(TANK), config: DEFAULT_CONFIG, days: 2 }).state;
    expect(HOURS_AHEAD).toBe(48);
    for (const id of GAUGE_IDS) expect(seen[id].at(-1)).toEqual(GAUGES[id].read(lived));
  });

  it('stops the clock, and the band goes back once it is laid or the clock runs', () => {
    const lab = labWith(TANK);
    void lab.getState().play(ID);
    lab.getState().reachFor(ID, 'feed');
    expect(lab.getState().running).toBeNull();
    const { band } = lab.getState();
    expect(band).toMatchObject({ shows: 'act', reach: { hand: 'feed' } });
    lab.getState().act(ID, (band as { reach: Reach }).reach);
    expect(lab.getState().band).toBeNull();
    lab.getState().show({ shows: 'verbs' });
    void lab.getState().play(ID);
    expect(lab.getState().band).toBeNull();
  });

  it('starts a tank over at another size with its fittings, empty', () => {
    const lab = labWith(TANK);
    lab.getState().act(ID, { hand: 'size', settings: { gallons: 75 } });
    const { state, history, keeper } = lab.getState().tanks[ID]!;
    expect(sayWithUnit('water', GAUGES.water.read(state))).toBe('75.0 gal');
    expect([state.fish, state.plants, state.colonies]).toEqual([[], [], []]);
    expect(state.equipment.heater).toEqual({ ...TANK.state.equipment.heater, isOn: false });
    expect(state.equipment.hardscape.items).toHaveLength(TANK.state.equipment.hardscape.items.length);
    expect(history.ticks).toEqual([0]);
    for (const entry of keeper.schedule) if ('every' in entry) expect(dueIn(entry, state.tick)).toBeLessThanOrEqual((entry.every + 1) * 24);
  });
});

describe('the record', () => {
  it('knows when the keeper last did a thing before the tank was opened', () => {
    const { id, life } = PRESETS.find((preset) => preset.life.some((entry) => entry.action.type === 'feed' && 'every' in entry && entry.every === 1 && !entry.until))!;
    const tank = freshTank(id);
    const never = HAND_IDS.find((hand) => !life.some(({ action }) => action.type === hand) && !Object.keys(tank.state.equipment).includes(hand))!;
    expect(tank.state.tick - lastDone(id, tank, 'feed')!).toBe(24 - KEEPER_HOUR);
    expect(lastDone(id, tank, never)).toBeNull();
  });

  it('holds what a hand did beside what the keeper did, by the hour', async () => {
    const lab = createLab(
      (state, by, untilTick) => Promise.resolve(runForward(state, { keeper: by, config: DEFAULT_CONFIG, untilTick })),
      () => {},
      { load: () => Promise.resolve({}), keep: vi.fn(), forget: vi.fn() },
      { [ID]: { ...freshTank(ID), keeper: { schedule: [{ every: 1, action: { type: 'waterChange', amount: 0.1 } }] } } }
    );
    const start = lab.getState().tanks[ID]!.state.tick;
    lab.getState().act(ID, { hand: 'heater', settings: { enabled: false, targetTemperature: 25, wattage: 150 } });
    await lab.getState().forward(ID, 1);
    const tank = lab.getState().tanks[ID]!;
    const deeds = deedsOf(tank);
    expect(deeds[0]).toEqual({ tick: start, by: 'hand', hand: 'heater', title: 'Switch the heater off' });
    expect(deeds.slice(1)).toEqual([{ tick: start + KEEPER_HOUR, by: 'keeper', hand: 'waterChange', title: 'Change water' }]);
    expect(lastDone(ID, tank, 'heater')).toBe(start);
  });

  it('tells a device switched off from one never fitted', () => {
    const lab = labWith(TANK);
    lab.getState().act(ID, { hand: 'filter', settings: { enabled: false, type: 'canister' } });
    const tank = lab.getState().tanks[ID]!;
    expect(isRunning(tank.state, 'filter')).toBe(false);
    expect(fittedTo(ID, tank)).toContain('filter');
    const never = DEVICE_IDS.filter((device) => !isRunning(freshTank(ID).state, device) && !isRunning(TANK.state, device));
    expect(fittedTo(ID, tank).filter((device) => never.includes(device))).toEqual([]);
  });
});

describe('the keeper', () => {
  it('leaves a chore alone while it is taken over, and has it back after', async () => {
    const lab = labWith(TANK);
    const [{ action: { type: chore } }] = TANK.keeper.schedule as [ScheduleEntry];
    lab.getState().takeOver(ID, chore, true);
    const types = (): string[] => atWork(lab.getState().tanks[ID]!).schedule.map(({ action }) => action.type);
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
});

describe('what comes first', () => {
  const clean = tankOf({}, ...fishOf(6, 'neon_tetra'));
  const keeper = { schedule: [{ every: 7, action: { type: 'waterChange' as const, amount: 0.25 } }] };

  it('is a water change while nothing is wrong, with what it does to nitrate', () => {
    expect(leadFor(clean, keeper)).toMatchObject({ reach: { hand: 'waterChange' }, title: 'Change 25% of the water', result: expect.stringMatching(/^nitrate /) });
  });

  it('is the dead while there are any', () => {
    expect(leadFor(TANK.state, TANK.keeper)?.reach.hand).toBe('removeBodies');
  });

  it('is a filter for a tank with nothing in it', () => {
    expect(leadFor(tankOf({ filter: { enabled: false } }), { schedule: [] })?.reach.hand).toBe('filter');
  });
});

describe('the verdict', () => {
  const keeper = { schedule: [] };
  const state = tankOf(
    { initialTemperature: 26, roomTemperature: 22, tapWaterTemperature: 12, heater: { enabled: true, targetTemperature: 26, wattage: 300 } },
    ...fishOf(2, 'angelfish'),
    { type: 'addPlant', species: 'java_fern', initialSize: 50 }
  );
  const judge = (reach: Reach): ReturnType<typeof verdict> => {
    const after = reached(state, reach);
    return verdict({ now: readAll(state), after: readAll(after), edges: edgesOf(after) }, { left: forecast(state, keeper), done: forecast(after, keeper) });
  };

  it('names the fish a change is too cold for', () => {
    expect(judge({ hand: 'waterChange', settings: { share: 0.7, vacuum: 0 } })).toMatchObject({ harm: true, text: expect.stringMatching(/^Temperature drops to .* the angelfish need\. It is back in /) });
  });

  it('does not call a fish safe that is only safe by night', () => {
    const run = (ph: (hour: number) => number): ReturnType<typeof forecast> => ({
      ...forecast(state, keeper),
      ph: Array.from({ length: HOURS_AHEAD + 1 }, (_, hour) => ph(hour)),
    });
    const reads = readAll(state);
    const [, most] = FISH_SPECIES_DATA.angelfish.phRange;
    const said = verdict({ now: reads, after: reads, edges: edgesOf(state) }, { left: run(() => 7), done: run((hour) => (hour % 24 < 12 ? most + 0.4 : 7)) });
    expect(said).toEqual({ harm: true, text: `pH rises to ${(most + 0.4).toFixed(2)}, over the ${most.toFixed(2)} the angelfish can take. In two days it is there still.` });
  });

  it('has nothing to say of an act that takes nothing past its line', () => {
    expect(judge({ hand: 'dose', settings: { ml: 1 } })).toBeNull();
  });
});

describe('how two days compare', () => {
  const hours = (read: (hour: number) => number): number[] => Array.from({ length: HOURS_AHEAD + 1 }, (_, hour) => read(hour));

  it('says when they meet for good', () => {
    expect(outcome('nitrite', hours(() => 1), hours((hour) => (hour < 16 ? 0.5 : 1)), 14)).toBe('By 6 am tomorrow it makes no difference.');
  });

  it('does not take a daily crossing for meeting', () => {
    const swing = (by: number) => (hour: number): number => 8 + by * Math.sin((hour / 24) * 2 * Math.PI);
    expect(outcome('oxygen', hours(swing(1)), hours(swing(0.2)), 14)).toMatch(/^Furthest apart at 8 pm today: 8.2 mg\/L, not 9.0/);
  });

  it('says where they end while they stand apart', () => {
    expect(outcome('nitrate', hours(() => 20), hours(() => 10), 14)).toBe('In two days 10.0 ppm, not 20.0.');
    expect(outcome('nitrate', hours(() => 20), hours(() => 20), 14)).toBe('Nitrate goes on as it would have.');
  });
});

it('the busy tank is one its film shows in', () => {
  expect(bloomCoverage(TANK.state, 'film')).toBeGreaterThan(5);
});
