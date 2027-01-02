import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { applyAction } from './index.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { checkAlerts } from '../alerts/index.js';
import { NO_ORGANICS } from '../base/organics.js';
import { ofFood } from '../tests/organics.js';

const holding = (grams: number): SimulationState =>
  produce(createSimulation({ tankCapacity: 40 }), (draft) => void (draft.resources.carrion = ofFood(grams)));

describe('removeBodies', () => {
  it('takes out every body and nothing else', () => {
    const before = holding(0.5);
    const { state } = applyAction(before, { type: 'removeBodies' });
    expect(state.resources).toEqual({ ...before.resources, carrion: NO_ORGANICS });
    expect(state.logs).toHaveLength(before.logs.length + 1);
  });

  it('takes out what a body of no weight still holds', () => {
    const ghost = produce(holding(0), (draft) => void (draft.resources.carrion.carbon = 0.01));
    expect(applyAction(ghost, { type: 'removeBodies' }).state.resources.carrion).toEqual(NO_ORGANICS);
  });

  it('leaves a tank with none in it as it was', () => {
    const clear = holding(0);
    expect(applyAction(clear, { type: 'removeBodies' }).state).toBe(clear);
  });
});

describe('the dead-body alert', () => {
  const raised = (state: SimulationState): boolean => checkAlerts(state).alertState.deadBody;

  it('stands while a body lies there and clears once it is out', () => {
    const dead = holding(0.5);
    expect(raised(dead)).toBe(true);
    expect(raised(applyAction(dead, { type: 'removeBodies' }).state)).toBe(false);
  });
});
