import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG } from '../../simulation/index.js';
import { SAMPLE_HOUR, historyOf, joinHistory, runForward, type Run } from '../../keeper/index.js';
import { openPreset } from '../../presets/index.js';
import { TABLE } from '../scenarios/readings.js';
import { runScenario } from '../scenarios/run.js';
import { findSetup } from '../scenarios/setups.js';

const DAYS = 7;

describe('a preset carried forward a day at a time and in the scenarios', () => {
  it('records in the one what the other prints', () => {
    const { state, keeper } = openPreset('community');
    let run: Run = { state, history: historyOf(state, DEFAULT_CONFIG) };
    for (let day = 1; day <= DAYS; day++) {
      const next = runForward(run.state, { keeper, config: DEFAULT_CONFIG, untilTick: state.tick + day * 24, sampleEvery: 1 });
      run = { state: next.state, history: joinHistory(run.history, next.history) };
    }
    const { ticks, readings, alive } = run.history;
    const table = runScenario(findSetup('community'), { days: DAYS, config: DEFAULT_CONFIG });

    table.days.forEach((day, column) => {
      const at = ticks.indexOf(state.tick + (day - 1) * 24 + SAMPLE_HOUR);
      expect(at).toBeGreaterThanOrEqual(0);
      for (const { id, digits, shown = (value: number): number => value } of TABLE) {
        const recorded = readings[id][at]!;
        const printed = recorded === null ? null : Math.round(shown(recorded, state.tank.capacity) * 10 ** digits) / 10 ** digits;
        expect([id, table.cells[id][column]!.value]).toEqual([id, printed]);
      }
      for (const [species, counts] of table.alive) expect(alive[species]![at]).toBe(counts[column]);
    });
  });
});
