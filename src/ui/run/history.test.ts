import { describe, it, expect } from 'vitest';
import { DEFAULT_CONFIG, applyAction, createSimulation } from '../../simulation/index.js';
import { historyOver } from '../../cli/__tests__/history.js';
import { RUN_HISTORY_CAP, carryRun, changeRun, openRun, recorded, retuneRun } from './history.js';

const nobody = { schedule: [] };

describe('a run past its cap', () => {
  it('keeps the last month of hours, and tallies the whole run', () => {
    const opened = openRun(createSimulation({ tankCapacity: 60 }, 1), DEFAULT_CONFIG);
    const { state } = applyAction(opened.state, { type: 'waterChange', amount: 0.5 }, DEFAULT_CONFIG);
    const hours = RUN_HISTORY_CAP + 24;
    let run = changeRun(opened, state, DEFAULT_CONFIG);
    for (const until of [RUN_HISTORY_CAP - 24, hours]) run = carryRun(run, until, nobody, DEFAULT_CONFIG);

    expect(run.history.ticks).toHaveLength(RUN_HISTORY_CAP);
    expect(run.history.ticks[RUN_HISTORY_CAP - 1]).toBe(hours);
    expect(run.history.tallies).toMatchObject({ hours, waterChangedL: 30 });
  });
});

describe('a run retuned', () => {
  it('reads its last hour again under the config it goes on with, no hour added', () => {
    const { state } = applyAction(createSimulation({ tankCapacity: 60 }, 1), { type: 'addPlant', species: 'amazon_sword' }, DEFAULT_CONFIG);
    const opened = openRun(state, DEFAULT_CONFIG);
    const { optics } = DEFAULT_CONFIG;
    const darker = { ...DEFAULT_CONFIG, optics: { ...optics, leafAttenuationPerLai: 2 * optics.leafAttenuationPerLai } };
    const { ticks, readings } = retuneRun(opened, darker).history;
    expect(ticks).toEqual(opened.history.ticks);
    expect(readings.shade[0]!).toBeGreaterThan(opened.history.readings.shade[0]!);
  });
});

describe('a recorded reading', () => {
  it('shows KH as a kit does, 0 once acid has outrun the buffer, and a gap where the tank was dry', () => {
    const history = historyOver([0, 1, 2]);
    history.readings.kh = [1.5, -0.4, null];
    expect(recorded(history, 'kh')).toEqual([1.5, 0, null]);
  });
});
