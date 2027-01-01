import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { getDgh, getDkh, getPpm, isOvergrown } from '../../index.js';
import type { Keeper } from '../../keeper/index.js';
import { PRESETS } from '../../presets/index.js';
import type { ReadingId } from '../../readings/index.js';
import { DAY } from '../figures.js';
import { freshTank } from '../grow/fresh.js';
import { carryOn, lifeOf } from '../hands/keeping.js';
import { carried, handled } from '../tank/tank.js';
import type { LabTank, Reach } from '../terms.js';
import { fishOf, labTankOf, tankOf } from '../testing.js';
import { TALLIED, columnsOf, stepBegan, type Causes, type Tallied } from './days.js';
import { MOVED_DAYS, SAMPLE_EVERY } from './sampling.js';

/** The reading each stock of the water is recorded under, and what one of the stock comes to in it. */
const READ_AS: Partial<Record<Tallied, { as: ReadingId; per: (water: number, capacity: number) => number }>> = {
  water: { as: 'level', per: (_, capacity) => 100 / capacity },
  temperature: { as: 'temp', per: () => 1 },
  oxygen: { as: 'o2', per: () => 1 },
  co2: { as: 'co2', per: () => 1 },
  ammonia: { as: 'tan', per: (water) => getPpm(1, water) },
  nitrite: { as: 'no2', per: (water) => getPpm(1, water) },
  nitrate: { as: 'no3', per: (water) => getPpm(1, water) },
  phosphate: { as: 'po4', per: (water) => getPpm(1, water) },
  potassium: { as: 'k', per: (water) => getPpm(1, water) },
  iron: { as: 'fe', per: (water) => getPpm(1, water) },
  kh: { as: 'kh', per: (water) => getDkh(1, water) },
  gh: { as: 'gh', per: (water) => getDgh(1, water) },
  food: { as: 'food', per: () => 1 },
  waste: { as: 'waste', per: () => 1 },
  carrion: { as: 'bodies', per: () => 1 },
  debris: { as: 'debris', per: () => 1 },
  nitrosomonas: { as: 'nitrosomonas', per: () => 1 },
  comammox: { as: 'comammox', per: () => 1 },
  mediaAob: { as: 'media_aob', per: () => 1 },
  nob: { as: 'nob', per: () => 1 },
  mediaNob: { as: 'media_nob', per: () => 1 },
  mulm: { as: 'mulm', per: () => 1 },
};

const sum = (causes: Causes, from: number): number => Object.values(causes).reduce((all, column) => all + column.slice(from).reduce((a, b) => a + b, 0), 0);

const KEEPER: Keeper = {
  schedule: [
    { every: 1, action: { type: 'feed', pinches: 1 } },
    { every: 1, action: { type: 'topOff' } },
    { every: 7, action: { type: 'waterChange', amount: 0.3, vacuum: 0.3 } },
    { every: 7, action: { type: 'dose', amountMl: 2 } },
    { every: 14, action: { type: 'filterClean', water: 'tank' } },
  ],
};

const BUILT = labTankOf(
  tankOf(
    { filter: { enabled: true }, light: { enabled: true }, substrate: { type: 'gravel' } },
    ...fishOf(6, 'neon_tetra'),
    { type: 'addColony', species: 'nerite', count: 4 },
    { type: 'addPlant', species: 'java_fern', initialSize: 40 }
  ),
  { keeper: KEEPER }
);

const on = (tank: LabTank, ...beats: number[]): LabTank => beats.reduce((now, hours) => carried(now, carryOn(lifeOf(now), now.state.tick + hours)), tank);

function laid(tank: LabTank, ...reaches: Reach[]): LabTank {
  return reaches.reduce((now, reach) => {
    const next = handled(now, reach);
    expect(next, reach.hand).not.toBe(now);
    return next;
  }, tank);
}

/** What stood at the start of the first step on record that began on a sample, and all that came less all that went since, is what stands now. */
function closes({ state, history, days }: LabTank): void {
  const begin = days.ticks.findIndex((tick) => history.ticks.includes(stepBegan(tick)));
  expect(begin, 'no step on record began on a sample').toBeGreaterThanOrEqual(0);
  const sample = history.ticks.indexOf(stepBegan(days.ticks[begin]!));
  const last = history.ticks.length - 1;
  expect(history.ticks[last]).toBe(days.ticks.at(-1));
  for (const [of, { as, per }] of Object.entries(READ_AS) as [Tallied, NonNullable<(typeof READ_AS)[Tallied]>][]) {
    const stood = (at: number): number => (history.readings[as][at] as number) / per((history.readings.level[at]! * state.tank.capacity) / 100, state.tank.capacity);
    const { feeds, drains } = days.moved[of];
    const [came, went] = [sum(feeds, begin), sum(drains, begin)];
    const off = came - went - (stood(last) - stood(sample));
    expect([of, Math.abs(off) <= 1e-4 * Math.max(came, went, Math.abs(stood(last)), Math.abs(stood(sample)), 1e-6)]).toEqual([of, true]);
  }
}

const STEPS = (MOVED_DAYS * DAY) / SAMPLE_EVERY;

describe('what fed and drained each stock, sample by sample', () => {
  it.each(PRESETS.map(({ id }) => id))('closes to the history of %s as it opens, ten days of it', (id) => {
    const tank = freshTank(id);
    closes(tank);
    if (tank.state.tick > MOVED_DAYS * DAY) expect(tank.days.ticks).toHaveLength(STEPS);
  });

  it.each(PRESETS.map(({ id }) => id))('closes on %s under a keeper never done with it, and names each chore', (id) => {
    const busy: Keeper = {
      schedule: [
        { every: 1, action: { type: 'feed', pinches: 1 } },
        { every: 2, action: { type: 'waterChange', amount: 0.4, vacuum: 0.5 } },
        { every: 2, action: { type: 'scrubAlgae' } },
        { every: 3, action: { type: 'filterClean', water: 'tap' } },
        { every: 4, action: { type: 'thinPlanting' } },
        { every: 5, action: { type: 'rescape' } },
        { every: 10, action: { type: 'layBed', bed: 'aqua_soil' } },
        { every: 10, action: { type: 'layBed', bed: 'gravel' } },
      ],
    };
    const tank = on({ ...freshTank(id), keeper: busy }, 12 * DAY);
    closes(tank);
    const named = new Set(Object.values(tank.days.moved).flatMap(({ feeds, drains }) => [...Object.keys(feeds), ...Object.keys(drains)]));
    for (const chore of ['waterChange', 'layBed']) expect(named).toContain(`keeper/${chore}`);
    if (freshTank(id).state.equipment.hardscape.items.length > 0) expect(named).toContain('keeper/rescape');
    for (const act of ['resetHardscape', 'removePlant']) expect(named).not.toContain(`keeper/${act}`);
  });

  it('names a chore of several acts as the chore, never as the acts', () => {
    const carpeted = tankOf(
      { substrate: { type: 'aqua_soil' } },
      ...Array.from({ length: 2 }, () => ({ type: 'addPlant', species: 'amazon_sword', initialSize: 40 }) as const)
    );
    const overgrown = produce(carpeted, (draft) => {
      const [sword] = draft.plants;
      while (!isOvergrown(draft)) draft.plants.push({ ...sword!, id: `sword-${draft.plants.length}` });
    });
    const tank = on(labTankOf(overgrown, { keeper: { schedule: [{ every: 1, action: { type: 'thinPlanting' } }] } }), DAY);
    expect(tank.state.plants.length).toBeLessThan(overgrown.plants.length);
    const named = Object.values(tank.days.moved).flatMap(({ feeds, drains }) => [...Object.keys(feeds), ...Object.keys(drains)]);
    expect(named).toContain('keeper/thinPlanting');
    expect(named).not.toContain('keeper/removePlant');
  });

  it('closes after thirty hours, acts and all', () => {
    closes(on(BUILT, 24, 6, 18));
    const acts: Reach[] = [
      { hand: 'waterChange', settings: { share: 0.3, vacuum: 0.5 } },
      { hand: 'dose', settings: { ml: 2 } },
      { hand: 'feed', settings: { type: 'feed', amount: 0.5 } },
    ];
    const acted = laid(on(BUILT, 24), ...acts);
    closes(acted);
    closes(on(acted, 24));
    expect(Object.keys(acted.days.moved.nitrate.drains)).toContain('hand/waterChange');
    expect(Object.keys(acted.days.moved.nitrate.feeds)).toContain('hand/dose');
    closes(on(laid(freshTank('overcrowded'), ...acts), 24));
  });

  it('closes after a fortnight and a visit of every chore, and keeps ten days', () => {
    const tank = on(BUILT, ...Array.from({ length: 5 }, () => 3 * DAY));
    expect(tank.state.tick - BUILT.state.tick).toBeGreaterThan(MOVED_DAYS * DAY);
    closes(tank);
    expect(tank.days.ticks.length).toBeLessThanOrEqual(STEPS + 1);
    for (const of of TALLIED) for (const side of ['feeds', 'drains'] as const) for (const column of Object.values(tank.days.moved[of][side])) expect(column).toHaveLength(tank.days.ticks.length);
  });

  it('names each chore of a visit apart', () => {
    const { nitrate } = on(BUILT, 10 * DAY).days.moved;
    expect(Object.keys(nitrate.drains)).toContain('keeper/waterChange');
    expect(Object.keys(nitrate.feeds)).toContain('keeper/dose');
    expect([...Object.keys(nitrate.drains), ...Object.keys(nitrate.feeds)]).not.toContain('keeper');
  });

  it('is the same however the hours are run', () => {
    const [once, often] = [on(BUILT, 30), on(BUILT, 1, 1, 7, 12, 9)];
    expect(often.days.ticks).toEqual(once.days.ticks);
    for (const [cause, column] of columnsOf(once.days.moved.oxygen.drains)) column.forEach((amount, i) => expect(Math.abs(often.days.moved.oxygen.drains[cause]![i]! - amount)).toBeLessThanOrEqual(1e-4 * amount));
  });

  it('keeps no more digits of a day lived here than of one a tank came with', () => {
    const { moved } = on(BUILT, 30, 1, 1).days;
    for (const of of TALLIED) for (const side of ['feeds', 'drains'] as const) for (const column of Object.values(moved[of][side])) for (const amount of column) expect(amount).toBe(Number(amount.toPrecision(5)));
  });

  it('counts a cell that moves house as neither born nor dead', () => {
    const { nitrosomonas, mediaAob } = on(BUILT, 48).days.moved;
    expect(sum(nitrosomonas.feeds, 0)).toBeGreaterThan(0);
    expect(sum(mediaAob.feeds, 0)).toBeGreaterThan(0);
  });
});
