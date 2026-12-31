import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, getMassFromPpm } from '../../index.js';
import { historyOf, joinHistory } from '../../keeper/index.js';
import { edgesOf } from '../bands/bands.js';
import { GAUGES } from '../bands/gauges.js';
import { HANDS } from '../hands/index.js';
import { carryOn } from '../hands/keeping.js';
import { freshTank } from '../grow/fresh.js';
import { carried, handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { DAY } from '../figures.js';
import { fishOf, tankOf } from '../testing.js';
import { LENSES, LENS_IDS, lensOf } from './lenses.js';
import { filterStops, marksOf, traceOf, type Band } from './record.js';

const state = tankOf({ filter: { enabled: true }, light: { enabled: true } }, ...fishOf(4, 'neon_tetra'));
const TANK: LabTank = { ...freshTank('bare'), state, history: historyOf(state, DEFAULT_CONFIG), hour: null, keeper: { schedule: [{ every: 1, action: { type: 'topOff' } }, { every: 1, action: { type: 'waterChange', amount: 0.1 } }] } };
const on = (tank: LabTank, hours: number): LabTank => carried(tank, carryOn({ state: tank.state, keeper: tank.keeper }, tank.state.tick + hours));

describe('a row of the recorder', () => {
  it('ends at the figure the tank stands at, and keeps to its thirty days', () => {
    const tank = freshTank('community');
    for (const id of LENS_IDS) {
      const trace = traceOf(lensOf(id), tank)!;
      const points = trace.points.flat();
      expect(points.at(-1)).toEqual({ tick: tank.state.tick, value: expect.closeTo(GAUGES[trace.gauge].read(tank.state)!, 1) });
      expect(points[0]!.tick).toBeGreaterThanOrEqual(tank.state.tick - 30 * DAY);
      for (const { value } of points) expect(value >= trace.domain[0] && value <= trace.domain[1]).toBe(true);
    }
  });

  it('keeps the day and the night of the lamp apart', () => {
    const values = traceOf(LENSES.light, on(TANK, 3 * DAY))!.points.flat().map(({ value }) => value > 0);
    const turns = values.filter((lit, i) => i > 0 && lit !== values[i - 1]).length;
    expect(turns).toBeGreaterThanOrEqual(5);
  });

  it('reaches past the end of its band while a figure is out of it, so the time out shows', () => {
    const { high } = edgesOf(state).nitrite!;
    const spiked = { ...state, resources: { ...state.resources, nitrite: getMassFromPpm(high!.watch * 1.6, state.resources.water) } };
    const later = { ...state, tick: state.tick + 6 };
    const history = [spiked, later].map((each, i) => historyOf({ ...each, tick: state.tick + 3 * i }, DEFAULT_CONFIG)).reduce(joinHistory);
    const trace = traceOf(LENSES.cycle, { state: later, history, done: [] })!;
    const [{ high: end }] = trace.bands as [Band];
    expect(end).toBeCloseTo(high!.watch, 2);
    expect(trace.points.flat().map(({ value }) => value > end!)).toEqual([true, false, false]);
    expect(trace.domain[1]).toBeGreaterThan(high!.watch);
    expect(trace.severity).toBe('safe');
  });
});

describe('the band behind a row', () => {
  const at = (each: LabTank['state'], tick: number): ReturnType<typeof historyOf> => historyOf({ ...each, tick }, DEFAULT_CONFIG);
  const shrimp = tankOf({}, ...fishOf(4, 'neon_tetra'), { type: 'addColony', species: 'cherry_shrimp', count: 10 });
  const [mild, strict] = [state, shrimp].map((each) => edgesOf(each).nitrite!.high!.watch) as [number, number];

  it('is the one of who lived there then', () => {
    expect(strict).toBeLessThan(mild);
    const between = (each: LabTank['state']): LabTank['state'] => ({ ...each, resources: { ...each.resources, nitrite: getMassFromPpm((mild + strict) / 2, each.resources.water) } });
    const now = { ...shrimp, tick: 9 };
    const history = [at(tankOf({}), 0), at(between(state), 3), at(between(shrimp), 6), at(now, 9)].reduce(joinHistory);
    const { bands } = traceOf(LENSES.cycle, { state: now, history, done: [] })!;
    expect(bands.map(({ from, until }) => [from, until])).toEqual([[0, 3], [3, 6], [6, 9]]);
    expect(bands[0]!.high).toBeUndefined();
    expect([bands[1]!.high, bands[2]!.high]).toEqual([expect.closeTo(mild, 2), expect.closeTo(strict, 2)]);
  });

  it('is judged as its figure reads: one no further past the end than it is shown to stays on it', () => {
    const over = (by: number): number => {
      const spilt = { ...state, resources: { ...state.resources, nitrite: getMassFromPpm(mild + by, state.resources.water) } };
      const { points, bands, severity } = traceOf(LENSES.cycle, { state: spilt, history: at(spilt, state.tick), done: [] })!;
      expect(severity === 'safe').toBe(points.flat().every(({ value }) => value <= bands.at(-1)!.high!));
      return points.flat().at(-1)!.value - bands.at(-1)!.high!;
    };
    expect(over(0.003)).toBeLessThanOrEqual(0);
    expect(over(0.03)).toBeGreaterThan(0);
  });
});

describe('the marks on the clock', () => {
  it('are what the keeper and the hand did, each at its hour', () => {
    const off = handled(on(TANK, DAY), { hand: 'filter', settings: { enabled: false, type: state.equipment.filter.type } });
    const marks = marksOf(off);
    expect(marks.map(({ by }) => by)).toEqual(['keeper', 'hand']);
    expect(marks[1]).toEqual({ tick: state.tick + DAY, by: 'hand', titles: ['Switch the filter off'] });
  });

  it('leave out what the keeper does every day, and keep what comes round by the week', () => {
    const keeper: LabTank['keeper'] = { schedule: [{ every: 1, action: { type: 'topOff' } }, { every: 7, action: { type: 'waterChange', amount: 0.1 } }] };
    const titles = marksOf(on({ ...TANK, keeper }, 22 * DAY)).flatMap((mark) => mark.titles);
    expect(new Set(titles)).toEqual(new Set([HANDS.waterChange.name]));
    expect(titles.length).toBeGreaterThan(1);
  });

  it('show how long the filter stood still', () => {
    const off = on(handled(on(TANK, DAY), { hand: 'filter', settings: { enabled: false, type: state.equipment.filter.type } }), 2 * DAY);
    const [stop, ...others] = filterStops(off);
    expect(others).toEqual([]);
    expect(stop).toEqual({ from: state.tick + DAY, until: off.state.tick });
    const back = on(handled(off, { hand: 'filter', settings: { enabled: true, type: state.equipment.filter.type } }), DAY);
    expect(filterStops(back)).toHaveLength(1);
    expect(filterStops(back)[0]!.until).toBeLessThanOrEqual(off.state.tick + 3);
    expect(filterStops(TANK)).toEqual([]);
  });
});
