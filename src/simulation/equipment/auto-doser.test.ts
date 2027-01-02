import { describe, it, expect } from 'vitest';
import { applyAction } from '../actions/index.js';
import { createSimulation } from '../create-simulation.js';
import { FERTILIZER_FORMULA, NUTRIENTS } from '../base/nutrients.js';
import type { SimulationState } from '../tank/state.js';
import { runHour } from '../hour/tick.js';
import { autoDoserUpdate } from './auto-doser.js';
import type { AutoDoser } from '../tank/fittings.js';

function tankAt(tick: number, doser: Partial<AutoDoser> = {}): SimulationState {
  return { ...createSimulation({ tankCapacity: 40, autoDoser: { enabled: true, doseAmountMl: 3, startHour: 8, ...doser } }, 1), tick };
}

describe('autoDoserUpdate', () => {
  it('adds dose × formula of every nutrient at its hour, and only then', () => {
    for (let hour = 0; hour < 48; hour++) {
      expect(autoDoserUpdate(tankAt(hour))).toEqual(
        hour % 24 === 8 ? NUTRIENTS.map((resource) => ({ resource, cause: 'auto-doser', delta: 3 * FERTILIZER_FORMULA[resource] })) : []
      );
    }
  });

  it('does nothing when off', () => {
    expect(autoDoserUpdate(tankAt(8, { enabled: false }))).toEqual([]);
  });
});

describe('the devices that run once a day', () => {
  const daily = { autoDoser: { enabled: true, startHour: 8 }, autoFeeder: { enabled: true, startHour: 8 } };

  /** The ticks at which each ran over three days, the tank saved and opened again after every hour. */
  function ran(from: SimulationState): Record<'auto-doser' | 'auto-feeder', number[]> {
    const ticks = { 'auto-doser': [] as number[], 'auto-feeder': [] as number[] };
    let state = from;
    for (let hour = 0; hour < 72; hour++) {
      const { transfers, end } = runHour(state);
      for (const cause of ['auto-doser', 'auto-feeder'] as const) if (transfers.some((transfer) => transfer.cause === cause)) ticks[cause].push(end.tick);
      state = JSON.parse(JSON.stringify(end)) as SimulationState;
    }
    return ticks;
  }

  const tank = createSimulation({ tankCapacity: 40, ...daily }, 1);

  it('run once each day at their hour, across a save and a load', () => {
    expect(ran(tank)).toEqual({ 'auto-doser': [8, 32, 56], 'auto-feeder': [8, 32, 56] });
  });

  it('miss the day an outage spans their hour of, and make none of it up', () => {
    const cut = (state: SimulationState, device: 'autoDoser' | 'autoFeeder'): SimulationState => applyAction(state, { type: 'cutPower', device, hours: 12 }).state;
    expect(ran(cut(cut(tank, 'autoDoser'), 'autoFeeder'))).toEqual({ 'auto-doser': [32, 56], 'auto-feeder': [32, 56] });
  });

  /** The tank with its doser set so once its hour `hour` has passed. */
  const setAfter = (hour: number, from: SimulationState, settings: Partial<AutoDoser>): SimulationState => {
    let state = from;
    while (state.tick < hour) state = runHour(state).end;
    return applyAction(state, { type: 'setDevice', device: 'autoDoser', settings }).state;
  };

  it('run again the same day when moved to a later hour of it', () => {
    expect(ran(setAfter(9, tank, { startHour: 15 }))['auto-doser']).toEqual([15, 39, 63]);
  });

  it('wait for the next day when switched on during their own hour', () => {
    const off = createSimulation({ tankCapacity: 40, ...daily, autoDoser: { enabled: false, startHour: 8 } }, 1);
    expect(ran(setAfter(8, off, { enabled: true }))['auto-doser']).toEqual([32, 56, 80]);
  });
});
