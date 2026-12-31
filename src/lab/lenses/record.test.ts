import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, getMassFromPpm } from '../../index.js';
import { historyOf, joinHistory } from '../../keeper/index.js';
import { edgesOf } from '../hands/bands.js';
import { GAUGES } from '../hands/gauges.js';
import { carryOn } from '../hands/keeping.js';
import { carried, freshTank, handled } from '../tank/tank.js';
import type { LabTank } from '../terms.js';
import { fishOf, tankOf } from '../testing.js';
import { LENSES, LENS_IDS, lensOf } from './lenses.js';
import { filterStops, marksOf, traceOf } from './record.js';

const DAY = 24;

const state = tankOf({ filter: { enabled: true }, light: { enabled: true } }, ...fishOf(4, 'neon_tetra'));
const TANK: LabTank = { ...freshTank('bare'), state, history: historyOf(state, DEFAULT_CONFIG), hour: null, keeper: { schedule: [{ every: 1, action: { type: 'topOff' } }, { every: 1, action: { type: 'waterChange', amount: 0.1 } }] } };
const on = (tank: LabTank, hours: number): LabTank => carried(tank, carryOn({ state: tank.state, keeper: tank.keeper }, tank.state.tick + hours));

describe('a row of the recorder', () => {
  it('ends at the figure the tank stands at, and keeps to its thirty days', () => {
    const tank = freshTank('community');
    for (const id of LENS_IDS) {
      const trace = traceOf(lensOf(id), tank)!;
      const points = trace.points.flat();
      expect(points.at(-1)).toEqual({ tick: tank.state.tick, value: GAUGES[trace.gauge].read(tank.state) });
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
    const trace = traceOf(LENSES.cycle, { state: later, history })!;
    expect(trace.band.high).toBe(high!.watch);
    expect(trace.points.flat().map(({ value }) => value > trace.band.high!)).toEqual([true, false, false]);
    expect(trace.domain[1]).toBeGreaterThan(high!.watch);
    expect(trace.severity).toBe('safe');
  });
});

describe('the marks on the clock', () => {
  it('are what the keeper and the hand did, each at its hour', () => {
    const off = handled(on(TANK, DAY), { hand: 'filter', settings: { enabled: false, type: state.equipment.filter.type } });
    const marks = marksOf(off);
    expect(marks.map(({ by }) => by)).toEqual(['keeper', 'hand']);
    expect(marks[1]).toEqual({ tick: state.tick + DAY, by: 'hand', titles: ['Switch the filter off'] });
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
