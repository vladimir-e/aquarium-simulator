import { expect, it } from 'vitest';
import { applyAction, bloomCoverage, createSimulation, type LogEntry, type SimulationState } from '../simulation/index.js';
import { runForward, type Schedule } from './index.js';

const YEARS = 2 * 365;

/** Enough acts a day to fill a new tank's log inside a month. */
const schedule: Schedule = [
  ...[0.05, 0.06, 0.07, 0.08, 0.09, 0.1, 0.11, 0.12].map((amount) => ({ every: 1, action: { type: 'waterChange', amount } as const })),
  { every: 1, action: { type: 'dose', amountMl: 0.1 } },
];

const tank = createSimulation({ tankCapacity: 20 }, 1);

interface Lived {
  /** The tank at the end of every month, and at its very end. */
  months: SimulationState[];
  written: LogEntry[];
}

function live(from: SimulationState): Lived {
  const lived: Lived = { months: [], written: [] };
  const { state } = runForward(from, {
    keeper: { schedule },
    days: YEARS,
    observe: ({ after, logs }) => {
      lived.written.push(...logs);
      if (after.tick % (30 * 24) === 0) lived.months.push(after);
    },
  });
  lived.months.push(state);
  return lived;
}

it('two years on, a tank saves no larger than it did at a month, or with every line it was told to keep, and lives the one life', () => {
  const bounded = live(tank);
  const { state: unbounded, logs: told } = applyAction(tank, { type: 'setLogLimit', limit: null });
  const whole = live(unbounded);

  const size = (state: SimulationState): number => JSON.stringify(state).length;
  const [month, end] = [bounded.months[0]!, bounded.months.at(-1)!];
  expect(Math.abs(size(end) / size(month) - 1)).toBeLessThan(0.05);

  expect(bloomCoverage(end, 'film')).toBeGreaterThan(0);

  const all = whole.months.at(-1)!.logs;
  expect(all).toEqual([...tank.logs, ...told, ...whole.written]);
  expect(whole.written).toEqual(bounded.written);
  expect(end.logs).toEqual(all.slice(-end.logLimit!));
  expect(all.length).toBeGreaterThan(10 * end.logs.length);

  const lifeOf = ({ logs: _, logLimit: __, ...life }: SimulationState): object => life;
  expect(bounded.months.map(lifeOf)).toEqual(whole.months.map(lifeOf));
}, 180_000);
