import { expect, it } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import { MORTALS, recordDeath } from './deaths.js';
import { coverage, logText, measured, type LogEntry } from './logging.js';

it('counts a death and tells it, what it was of in words and as data', () => {
  const tank = { ...createSimulation({ tankCapacity: 40 }, 1), tick: 9 };
  const logs: LogEntry[] = [];
  const mourning = produce(tank, (draft) => {
    logs.push(recordDeath(draft, 'fish', 'Neon Tetra died', 'age'));
    logs.push(recordDeath(draft, 'blooms', measured`Film died back from ${coverage(12)} coverage`, 'nutrients'));
  });
  expect(logs).toMatchObject([
    { tick: 9, severity: 'warning', event: 'fish-died', diedOf: 'age' },
    { tick: 9, severity: 'warning', event: 'algae-died', diedOf: 'nutrients' },
  ]);
  expect(logs.map((log) => logText(log))).toEqual(['Neon Tetra died (old age)', 'Film died back from 12.0 % coverage (nutrient deficiency)']);
  expect(MORTALS.map((mortal) => mourning.deaths[mortal].count)).toEqual([1, 0, 0, 1]);
  expect(mourning.deaths.fish.last).toBe(9);
});
