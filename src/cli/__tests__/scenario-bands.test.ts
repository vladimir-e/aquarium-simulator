import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, alertLines, createSimulation, stockColony } from '../../simulation/index.js';
import type { Band } from '../../readings/index.js';
import { TABLE, classify, gradeReading, tableBands, type TableId, type TableReading } from '../scenarios/readings.js';

const band: Band = { green: [0, 40], amber: [0, 80], why: '' };
const EMPTY = createSimulation({ tankCapacity: 60 }, 1);
const BANDS = tableBands(EMPTY, DEFAULT_CONFIG);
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
    const temp = BANDS.temp!;
    expect(classify(72, temp)).toBe('A');
    expect(classify(60, temp)).toBe('R');
  });

  it('leaves a missing value unbanded', () => {
    expect(gradeReading(reading('fish_health'), null, { day: 7, cycled: true, start: null, bands: BANDS })).toBeNull();
  });

  it('leaves a reading with no band ungraded, unless its setup bands it', () => {
    const context = { day: 7, cycled: true, start: 100, bands: BANDS };
    expect(gradeReading(reading('aob'), 5, context)).toBeNull();
    expect(gradeReading(reading('aob'), 5, { ...context, overrides: { aob: band } })).toBe('G');
  });

  it('holds cycle readings of an uncycled start until its grace month is out', () => {
    const no2 = reading('no2');
    expect(gradeReading(no2, 3, { day: 7, cycled: false, start: 0, bands: BANDS })).toBeNull();
    expect(gradeReading(no2, 3, { day: 30, cycled: false, start: 0, bands: BANDS })).toBe('R');
    expect(gradeReading(no2, 3, { day: 7, cycled: true, start: 0, bands: BANDS })).toBe('R');
    expect(gradeReading(reading('no3'), 100, { day: 7, cycled: false, start: 0, bands: BANDS })).toBe('R');
  });

  it('bands a count as a share of its start', () => {
    const fish = reading('fish');
    expect(gradeReading(fish, 10, { day: 90, cycled: true, start: 10, bands: BANDS })).toBe('G');
    expect(gradeReading(fish, 8, { day: 90, cycled: true, start: 10, bands: BANDS })).toBe('A');
    expect(gradeReading(fish, 5, { day: 90, cycled: true, start: 10, bands: BANDS })).toBe('R');
    expect(gradeReading(fish, 0, { day: 90, cycled: true, start: 0, bands: BANDS })).toBeNull();
  });

  it('bands what died as the share of the start it leaves', () => {
    const died = (value: number, start = 10): unknown => gradeReading(reading('plants_died'), value, { day: 90, cycled: true, start, bands: BANDS });
    expect([died(0), died(1), died(4), died(6), died(25)]).toEqual(['G', 'G', 'A', 'R', 'R']);
    expect(died(0, 0)).toBeNull();
  });

  it('lets a setup override a band', () => {
    const overrides = { temp: { green: [62, 76], amber: [56, 80], why: '' } } as const;
    expect(gradeReading(reading('temp'), 68, { day: 1, cycled: true, start: 68, bands: BANDS })).toBe('R');
    expect(gradeReading(reading('temp'), 68, { day: 1, cycled: true, start: 68, bands: BANDS, overrides })).toBe('G');
  });

  it('reads a list of bands by the days each holds to, and the table’s own past the last', () => {
    const wide: Band = { green: [0, 3], amber: [0, 6], why: '' };
    const overrides = { no2: [{ ...wide, until: 15 }, { ...wide, green: [0, 1], until: 30 }] } as const;
    const on = (day: number): unknown => gradeReading(reading('no2'), 2, { day, cycled: true, start: 0, bands: BANDS, overrides });
    expect([on(15), on(16), on(30), on(31)]).toEqual(['G', 'A', 'A', 'R']);
  });

  it('grades each toxin against the alert lines of the tank it stands in', () => {
    const shrimpTank = { ...EMPTY, colonies: [stockColony('cherry_shrimp', 5)] };
    const [lines, tight, shrimp] = [alertLines(EMPTY), alertLines(shrimpTank), tableBands(shrimpTank, DEFAULT_CONFIG)];
    const context = { day: 7, cycled: true, start: null };
    const between = (toxin: 'ammonia' | 'nitrite'): number => (tight[toxin] + lines[toxin]) / 2;
    expect(gradeReading(reading('nh3'), between('ammonia'), { ...context, bands: BANDS })).toBe('G');
    expect(gradeReading(reading('nh3'), between('ammonia'), { ...context, bands: shrimp })).toBe('A');
    expect(gradeReading(reading('no2'), between('nitrite'), { ...context, bands: BANDS })).toBe('A');
    expect(gradeReading(reading('no2'), between('nitrite'), { ...context, bands: shrimp })).toBe('R');
    expect(gradeReading(reading('no3'), tight.nitrate * 1.01, { ...context, bands: BANDS })).toBe('A');
    expect(gradeReading(reading('no3'), tight.nitrate * 1.01, { ...context, bands: shrimp })).toBe('R');
  });

  it('prints its bands in the units and to the digits of its rows, whatever the size of the tank', () => {
    const printed = (tankCapacity: number): unknown => {
      const { temp, waste, mulm } = tableBands(createSimulation({ tankCapacity }, 1), DEFAULT_CONFIG);
      return [temp, waste, mulm].map((each) => [each!.green, each!.amber]);
    };
    for (const litres of [19, 75.7, 378.5]) expect(printed(litres)).toEqual([[[74, 82], [70, 86]], [[0, 10], [0, 50]], [[0, 100], [0, 500]]]);
  });
});
