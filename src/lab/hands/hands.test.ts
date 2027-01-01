import { describe, expect, it, vi } from 'vitest';
import { applyAction, frySize, type FishSpecies } from '../../index.js';
import { freshTank } from '../grow/fresh.js';
import { handled } from '../tank/tank.js';
import type { HandId, LabTank, Reach } from '../terms.js';
import { BUSY as TANK, BUSY_ID as ID, fishOf, labWith, tankOf } from '../testing.js';
import { DEVICE_IDS } from './devices.js';
import { HOURS_AHEAD, forecast, type Forecast } from './forecast.js';
import { GAUGES, GAUGE_IDS, readAll, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { actAll, type Control } from './hand.js';
import { DAILY_VERBS, HANDS, MORE_VERBS, reached } from './index.js';
import { noDays } from '../run/days.js';
import { dueIn, lifeOf, live, type Life } from './keeping.js';
import { titleOf } from './record.js';

it('fish go in at the age the engine’s shop sells them at', () => {
  const empty = tankOf({});
  const settings = HANDS.addFish.start(empty, { schedule: [] }) as { species: FishSpecies };
  const bought = applyAction(empty, { type: 'addFish', species: settings.species }).state;
  expect(reached(empty, { hand: 'addFish', settings }).fish[0]!.age).toBe(bought.fish[0]!.age);
});

describe('acts one after another', () => {
  const state = tankOf({});
  const topOff = { type: 'topOff' } as const;
  const feed = { type: 'feed', amount: 1 } as const;

  it('carry on past one with nothing to do', () => {
    expect(applyAction(state, topOff).outcome).toBe('idle');
    expect(actAll(state, [topOff, feed]).state).toEqual(applyAction(state, feed).state);
  });

  it('are none of them done where the tank refuses one', () => {
    expect(actAll(state, [feed, { type: 'feed', amount: 0 }]).state).toBe(state);
  });
});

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

/** What the busy tank is not: plants short of light and food, fish gone hungry, a crowd of fry, a tap softer than the water, and some of that dried up. */
const LEAN: LabTank = ((): LabTank => {
  const kit = { tankCapacity: 40, tapGh: 1, tapKh: 1, light: { enabled: true, par: 15 }, substrate: { type: 'sand' as const }, filter: { enabled: true, type: 'sponge' as const } };
  const plants = (['amazon_sword', 'java_fern'] as const).map((species) => ({ type: 'addPlant' as const, species, initialSize: 60 }));
  const fry = Array.from({ length: 12 }, () => ({ type: 'addFish' as const, species: 'guppy' as const, size: frySize('guppy') + 1 }));
  const stood = tankOf(kit, ...plants, ...fishOf(2, 'guppy'), ...fry);
  const { resources } = stood;
  return {
    ...freshTank('bare'),
    keeper: TANK.keeper,
    state: {
      ...stood,
      resources: { ...resources, water: resources.water * 0.95, gh: resources.gh * 8, kh: resources.kh * 4, nitrate: resources.water * 10 },
      plants: stood.plants.map((plant) => ({ ...plant, condition: 50, budget: { ...plant.budget, stores: { nitrate: 0, phosphate: 0, potassium: 0, iron: 0 } } })),
      fish: stood.fish.map((fish) => ({ ...fish, budget: { ...fish.budget, reserve: fish.budget.reserve * 0.3 } })),
    },
  };
})();

const HAND_IDS = Object.keys(HANDS) as HandId[];
const VERBS = HAND_IDS.filter((hand) => !(DEVICE_IDS as string[]).includes(hand));

describe('what a hand can do', () => {
  it('has every verb on the panel or a tap behind it', () => {
    const inSight = [...DAILY_VERBS, ...MORE_VERBS.flatMap(({ verbs }) => verbs)];
    expect([...inSight].sort()).toEqual([...VERBS].sort());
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
  it.each([...DEVICE_IDS, 'placeHardscape', 'liftHardscape', 'bed'] as const)('%s leaves one line on the log', (hand) => {
    const before = TANK.state;
    const after = ways(hand, TANK).map((settings) => reached(before, { hand, settings })).find((state) => state !== before)!;
    expect(after.logs).toHaveLength(before.logs.length + 1);
    const entry = after.logs.at(-1)!;
    expect(entry.tick).toBe(before.tick);
    expect(entry.event === 'device-set' ? entry.device : entry.event).toBe({ placeHardscape: 'hardscape-placed', liftHardscape: 'hardscape-lifted', bed: 'bed-laid' }[hand as string] ?? hand);
  });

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
      expect(tank.done.at(-1)).toEqual({ tick: shown.tick, hand, settings, title: titleOf(reach, TANK) });
    }
    expect(changed).toBeGreaterThan(0);
  });

  it.each(HAND_IDS)('%s opens on a stop of every slider it has', (hand) => {
    for (const settings of ways(hand, TANK)) {
      for (const control of HANDS[hand].controls(settings, TANK.state)) {
        if (control.kind !== 'amount') continue;
        const { value, min, max, step } = control;
        expect(value).toBeGreaterThanOrEqual(min);
        expect(value).toBeLessThanOrEqual(max);
        expect(Math.abs((value - min) / step - Math.round((value - min) / step))).toBeLessThan(1e-6);
      }
    }
  });

  const LEFT = [LEAN, TANK].map((tank) => ({ tank, left: forecast(lifeOf(tank)) }));

  /** Hours run at a time: most figures part in the first few. */
  const STRETCH = 6;

  /** Those of some figures that come apart from a tank left alone, by a tenth of the last digit they are shown to, within the two days; run no further than it takes. */
  function parting(ids: ReadonlySet<GaugeId>, life: Life, left: Forecast): GaugeId[] {
    const still = new Set(ids);
    const look = (state: Life['state'], hour: number): void => {
      for (const id of still) if (Math.abs((GAUGES[id].read(state) ?? 0) - (left[id][hour] ?? 0)) >= 0.1 * 10 ** -GAUGES[id].digits) still.delete(id);
    };
    const { tick } = life.state;
    let { state } = life;
    look(state, 0);
    while (still.size > 0 && state.tick < tick + HOURS_AHEAD) {
      ({ state } = live({ ...life, state }, { untilTick: state.tick + STRETCH, observe: ({ after }) => look(after, after.tick - tick) }));
    }
    return [...ids].filter((id) => !still.has(id));
  }

  it.each(HAND_IDS)('%s moves every figure it lists, in one tank or the other', (hand) => {
    const still = new Set(HANDS[hand].moves);
    for (const { tank, left } of LEFT) {
      if (typeof HANDS[hand].start(tank.state, tank.keeper) === 'string') continue;
      for (const settings of ways(hand, tank)) {
        const after = handled(tank, { hand, settings });
        if (after !== tank && still.size > 0) parting(still, lifeOf(after), left).forEach((id) => still.delete(id));
      }
    }
    expect([...still]).toEqual([]);
  });

  it.each(HAND_IDS)('%s shows the two days the tank then lives', async (hand) => {
    const tank = typeof HANDS[hand].start(LEAN.state, LEAN.keeper) === 'string' ? TANK : LEAN;
    const reach: Reach = { hand, settings: ways(hand, tank).find((settings) => handled(tank, { hand, settings }) !== tank)! };
    const shown = forecast(lifeOf(handled(tank, reach)));
    const hours = [readAll(handled(tank, reach).state)];
    const lab = labWith(tank, (life, untilTick) => {
      const run = live(life, { untilTick, observe: ({ after }) => hours.push(readAll(after)) });
      return Promise.resolve({ ...run, hour: TANK.hour!, days: noDays(), hours: [] });
    });
    lab.getState().act(ID, reach);
    await vi.waitUntil(() => lab.getState().running === null);
    while (hours.length <= HOURS_AHEAD) await lab.getState().forward(ID, 1);
    for (const id of GAUGE_IDS) expect(hours.slice(0, HOURS_AHEAD + 1).map((reads) => reads[id])).toEqual(shown[id]);
  });

  it.each(['addFish', 'addColony'] as const)('%s says how many more there is room for where it asks for too many', (hand) => {
    const state = tankOf({ tankCapacity: 1 });
    const settings = hand === 'addFish' ? { species: 'angelfish', count: 200, sex: null, size: 90 } : { species: 'nerite', count: 5000 };
    const room = Number(HANDS[hand].refusal!(state, settings).match(/room for (\d+) of them/)![1]);
    const put = (count: number): boolean => reached(state, { hand, settings: { ...settings, count } }) !== state;
    expect([put(room), put(room + 1)]).toEqual([true, false]);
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
    const { state, history, keeper, done } = lab.getState().tanks[ID]!;
    expect(sayWithUnit('water', GAUGES.water.read(state))).toBe('75.0 gal');
    expect([state.fish, state.plants, state.colonies]).toEqual([[], [], []]);
    expect(state.equipment.heater).toEqual({ ...TANK.state.equipment.heater, isOn: false });
    expect(state.equipment.hardscape.items).toHaveLength(TANK.state.equipment.hardscape.items.length);
    expect(history.ticks).toEqual([0]);
    expect(done).toHaveLength(1);
    for (const entry of keeper.schedule) if ('every' in entry) expect(dueIn(entry, state.tick)).toBeLessThanOrEqual((entry.every + 1) * 24);
  });
});
