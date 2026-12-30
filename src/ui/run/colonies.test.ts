import { describe, it, expect } from 'vitest';
import { applyAction, createSimulation, headCount, tick, type SimulationState } from '../../simulation/index.js';
import { DEFAULT_CONFIG as config } from '../../simulation/config/index.js';
import { readHourAhead } from './ahead.js';
import { colonyRow } from './colonies.js';
import { readLedger } from './ledger.js';
import { projectedDrift } from './status.js';
import { colonised } from '../../simulation/tests/stocking.js';
import { fishRecord } from '../../simulation/tests/fish.js';

describe('a colony on the console', () => {
  const state = applyAction(colonised(createSimulation({ tankCapacity: 80 }, 1)), {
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

  it('trends by what the hour costs it on average, not by the animals drawn', () => {
    const { losses, colony, vitality } = ahead.colonies[0];
    expect(losses.aged).toBeGreaterThan(0);
    const kept = headCount(colony) * (1 - losses.shed - losses.aged - losses.caught);
    const row = colonyRow(state.colonies[0], ahead.colonies[0]);
    expect(row.trend).toBe(projectedDrift(kept - headCount(state.colonies[0])));
    const dying = { ...ahead.colonies[0], vitality: { ...vitality, newCondition: 0 } };
    expect(colonyRow(state.colonies[0], dying).trend).toBe(projectedDrift(-headCount(state.colonies[0])));
  });

  it('names what takes its animals, the fish where there are any', () => {
    const rows = (tank: SimulationState): string[] =>
      readLedger(tank, config, readHourAhead(tank, config), { kind: 'colony', species: 'pest_snail' })!.budget.map((row) => row.key);
    expect(rows(state)).toContain('aged');
    expect(rows(state)).not.toContain('caught');
    const hunted = { ...state, fish: Array.from({ length: 4 }, (_, i) => fishRecord({ id: `a${i}`, species: 'angelfish' })) };
    expect(rows(hunted)).toContain('caught');
    const worn = { ...state, colonies: [{ ...state.colonies[0], condition: 40 }] };
    expect(rows(worn)).toContain('shed');
  });

  it('opens a ledger on the vitality the next tick charges it', () => {
    const ledger = readLedger(state, config, ahead, { kind: 'colony', species: 'pest_snail' })!;
    const next = tick(state, config).colonies[0];
    expect(ahead.colonies[0].vitality.newCondition).toBe(next.condition);
    expect(ledger.net).toBeCloseTo(24 * ahead.colonies[0].vitality.breakdown.net, 10);
    expect(readLedger(state, config, ahead, { kind: 'colony', species: 'nerite' })).toBeNull();
  });
});
