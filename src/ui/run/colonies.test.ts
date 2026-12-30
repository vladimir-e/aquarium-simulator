import { describe, it, expect } from 'vitest';
import { applyAction, createSimulation, tick } from '../../simulation/index.js';
import { DEFAULT_CONFIG as config } from '../../simulation/config/index.js';
import { readHourAhead } from './ahead.js';
import { colonyRow } from './colonies.js';
import { readLedger } from './ledger.js';

describe('a colony on the console', () => {
  const state = applyAction(createSimulation({ tankCapacity: 80 }, { bacteria: 'cycled' }, 1), {
    type: 'addColony',
    species: 'pest_snail',
    count: 40,
  }).state;
  const ahead = readHourAhead(state, config);

  it('reads as one row, its head count for a figure', () => {
    expect(colonyRow(state.colonies[0], ahead.colonies[0])).toMatchObject({
      kind: 'population',
      key: 'pest_snail',
      name: 'Pest Snail',
      figure: '~40',
      at: 1,
    });
  });

  it('opens a ledger on the vitality the next tick charges it', () => {
    const ledger = readLedger(state, config, ahead, { kind: 'colony', species: 'pest_snail' })!;
    const next = tick(state, config).colonies[0];
    expect(ahead.colonies[0].vitality.newCondition).toBe(next.condition);
    expect(ledger.net).toBeCloseTo(24 * ahead.colonies[0].vitality.breakdown.net, 10);
    expect(readLedger(state, config, ahead, { kind: 'colony', species: 'nerite' })).toBeNull();
  });
});
