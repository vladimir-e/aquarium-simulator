import { describe, expect, it, vi } from 'vitest';
import { frySize } from '../../index.js';
import { freshTank, handled } from '../tank/tank.js';
import type { HandId, LabTank, Reach } from '../terms.js';
import { BUSY as TANK, BUSY_ID as ID, fishOf, labWith, tankOf } from '../testing.js';
import { DEVICE_IDS } from './devices.js';
import { HOURS_AHEAD, forecast, type Forecast } from './forecast.js';
import { GAUGES, GAUGE_IDS, readAll, sayWithUnit, type GaugeId } from './gauges.js';
import type { Control } from './hand.js';
import { DAILY_VERBS, HANDS, MORE_VERBS, reached } from './index.js';
import { carryOn, dueIn, lifeOf, live } from './keeping.js';
import { leadFor } from './lead.js';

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

/** What the busy tank is not: plants short of light and food, fish gone hungry, a crowd of fry, and a tap softer than the water. */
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
      resources: { ...resources, gh: resources.gh * 8, kh: resources.kh * 4, nitrate: resources.water * 10 },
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

  /** Whether a figure comes apart by a tenth of the last digit it is shown to. */
  const parts = (id: GaugeId, left: Forecast, done: Forecast): boolean =>
    done[id].some((value, hour) => Math.abs((value ?? 0) - (left[id][hour] ?? 0)) >= 0.1 * 10 ** -GAUGES[id].digits);

  const LEFT = [LEAN, TANK].map((tank) => ({ tank, left: forecast(lifeOf(tank)) }));

  it.each(HAND_IDS)('%s moves every figure it lists, in one tank or the other', (hand) => {
    const still = new Set(HANDS[hand].moves);
    for (const { tank, left } of LEFT) {
      if (typeof HANDS[hand].start(tank.state, tank.keeper) === 'string') continue;
      for (const settings of ways(hand, tank)) {
        const after = handled(tank, { hand, settings });
        if (after === tank || still.size === 0) continue;
        const done = forecast(lifeOf(after));
        for (const id of still) if (parts(id, left, done)) still.delete(id);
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
      live(life, { untilTick, observe: (state) => hours.push(readAll(state)) });
      return Promise.resolve(carryOn(life, untilTick));
    });
    lab.getState().act(ID, reach);
    await vi.waitUntil(() => lab.getState().running === null);
    while (hours.length <= HOURS_AHEAD) await lab.getState().forward(ID, 1);
    for (const id of GAUGE_IDS) expect(hours.slice(0, HOURS_AHEAD + 1).map((reads) => reads[id])).toEqual(shown[id]);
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

  it('is bottled ammonia for a filter with nobody in the tank, until there is some in it', () => {
    const cycling = tankOf({ filter: { enabled: true, type: 'sponge' } });
    expect(leadFor(cycling, { schedule: [] })?.reach.hand).toBe('doseAmmonia');
    expect(leadFor(reached(cycling, { hand: 'doseAmmonia', settings: { ppm: 1 } }), { schedule: [] })).toBeNull();
  });
});

