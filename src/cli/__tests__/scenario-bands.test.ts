import { describe, it, expect } from 'vitest';
import { alertLines } from '../../simulation/livestock/tolerance.js';
import { stockColony } from '../../simulation/livestock/colonies/body.js';
import { TABLE, bandOf, classify, gradeReading, type Band, type TableId, type TableReading } from '../scenarios/readings.js';

const band: Band = { green: [0, 40], amber: [0, 80], why: '' };
const LINES = alertLines({ fish: [], colonies: [] });
const reading = (id: TableId): TableReading<TableId> => TABLE.find((r) => r.id === id)!;

describe('band classification', () => {
  it('grades inside green, inside amber only, and outside both', () => {
    expect(classify(20, band)).toBe('G');
    expect(classify(60, band)).toBe('A');
    expect(classify(90, band)).toBe('R');
  });

  it('counts the edges as inside', () => {
    expect(classify(40, band)).toBe('G');
    expect(classify(80, band)).toBe('A');
  });

  it('reads a two-sided band from below as well', () => {
    const temp = bandOf(reading('temp'), LINES)!;
    expect(classify(72, temp)).toBe('A');
    expect(classify(60, temp)).toBe('R');
  });

  it('leaves a missing value unbanded', () => {
    expect(gradeReading(reading('fish_health'), null, { day: 7, cycled: true, start: null, lines: LINES })).toBeNull();
  });

  it('leaves a reading with no band ungraded, unless its setup bands it', () => {
    const context = { day: 7, cycled: true, start: 100, lines: LINES };
    expect(gradeReading(reading('aob'), 5, context)).toBeNull();
    expect(gradeReading(reading('aob'), 5, { ...context, overrides: { aob: band } })).toBe('G');
  });

  it('holds cycle readings of an uncycled start until its grace month is out', () => {
    const no2 = reading('no2');
    expect(gradeReading(no2, 3, { day: 7, cycled: false, start: 0, lines: LINES })).toBeNull();
    expect(gradeReading(no2, 3, { day: 30, cycled: false, start: 0, lines: LINES })).toBe('R');
    expect(gradeReading(no2, 3, { day: 7, cycled: true, start: 0, lines: LINES })).toBe('R');
    expect(gradeReading(reading('no3'), 100, { day: 7, cycled: false, start: 0, lines: LINES })).toBe('R');
  });

  it('bands a count as a share of its start', () => {
    const fish = reading('fish');
    expect(gradeReading(fish, 10, { day: 90, cycled: true, start: 10, lines: LINES })).toBe('G');
    expect(gradeReading(fish, 8, { day: 90, cycled: true, start: 10, lines: LINES })).toBe('A');
    expect(gradeReading(fish, 5, { day: 90, cycled: true, start: 10, lines: LINES })).toBe('R');
    expect(gradeReading(fish, 0, { day: 90, cycled: true, start: 0, lines: LINES })).toBeNull();
  });

  it('bands what died as the share of the start it leaves', () => {
    const died = (value: number, start = 10): unknown => gradeReading(reading('plants_died'), value, { day: 90, cycled: true, start, lines: LINES });
    expect([died(0), died(1), died(4), died(6), died(25)]).toEqual(['G', 'G', 'A', 'R', 'R']);
    expect(died(0, 0)).toBeNull();
  });

  it('lets a setup override a band', () => {
    const overrides = { temp: { green: [62, 76], amber: [56, 80], why: '' } } as const;
    expect(gradeReading(reading('temp'), 68, { day: 1, cycled: true, start: 68, lines: LINES })).toBe('R');
    expect(gradeReading(reading('temp'), 68, { day: 1, cycled: true, start: 68, lines: LINES, overrides })).toBe('G');
  });

  it('reads a list of bands by the days each holds to, and the table’s own past the last', () => {
    const wide: Band = { green: [0, 3], amber: [0, 6], why: '' };
    const overrides = { no2: [{ ...wide, until: 15 }, { ...wide, green: [0, 1], until: 30 }] } as const;
    const on = (day: number): unknown => gradeReading(reading('no2'), 2, { day, cycled: true, start: 0, lines: LINES, overrides });
    expect([on(15), on(16), on(30), on(31)]).toEqual(['G', 'A', 'A', 'R']);
  });

  it('grades ammonia and nitrite against the alert lines of the tank they stand in', () => {
    const shrimp = alertLines({ fish: [], colonies: [stockColony('cherry_shrimp', 5)] });
    const context = { day: 7, cycled: true, start: null };
    const between = (toxin: 'ammonia' | 'nitrite'): number => (shrimp[toxin] + LINES[toxin]) / 2;
    expect(gradeReading(reading('nh3'), between('ammonia'), { ...context, lines: LINES })).toBe('G');
    expect(gradeReading(reading('nh3'), between('ammonia'), { ...context, lines: shrimp })).toBe('A');
    expect(gradeReading(reading('no2'), between('nitrite'), { ...context, lines: LINES })).toBe('A');
    expect(gradeReading(reading('no2'), between('nitrite'), { ...context, lines: shrimp })).toBe('R');
  });
});
