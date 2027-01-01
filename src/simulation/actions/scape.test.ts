import { describe, expect, it } from 'vitest';
import { applyAction } from './index.js';
import type { Action } from './types.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { rescape, resetHardscape } from '../equipment/refit.js';

const tank = createSimulation({ tankCapacity: 4, substrate: { type: 'gravel' }, hardscape: { items: [{ id: 'rock', type: 'neutral_rock' }] } }, 1);
const act = (state: SimulationState, action: Action): SimulationState => applyAction(state, action).state;
const wood = (id: string): Action => ({ type: 'placeHardscape', item: { id, type: 'driftwood' } });

describe('building', () => {
  it('does what the equipment says each move costs, and logs it', () => {
    const placed = act(tank, wood('wood'));
    expect(placed.equipment.hardscape.items.map(({ id }) => id)).toEqual(['rock', 'wood']);
    const lifted = act(placed, { type: 'liftHardscape', id: 'rock' });
    expect(lifted.equipment.hardscape.items.map(({ id }) => id)).toEqual(['wood']);
    const reset = act(lifted, { type: 'resetHardscape' });
    expect(reset.equipment).toEqual(resetHardscape(lifted).state.equipment);
    const laid = act(reset, { type: 'layBed', bed: 'aqua_soil' });
    expect(laid.equipment).toEqual(rescape(reset, 'aqua_soil').state.equipment);
    expect(laid.logs.slice(tank.logs.length)).toMatchObject([
      { event: 'hardscape-placed', pieces: [{ id: 'wood', type: 'driftwood' }] },
      { event: 'hardscape-lifted', pieces: [{ id: 'rock', type: 'neutral_rock' }] },
      { event: 'hardscape-reset', pieces: [{ id: 'wood', type: 'driftwood' }] },
      { event: 'bed-laid', from: 'gravel', to: 'aqua_soil' },
    ]);
  });

  it('refuses what the tank cannot take or does not have', () => {
    const full = act(tank, wood('wood'));
    expect(full.equipment.hardscape.items).toHaveLength(full.tank.hardscapeSlots);
    const refused: [SimulationState, Action][] = [
      [full, wood('more')],
      [tank, wood('rock')],
      [tank, { type: 'placeHardscape', item: { id: 'x', type: 'lava' as 'driftwood' } }],
      [tank, { type: 'placeHardscape' } as Action],
      [tank, { type: 'liftHardscape', id: 'gone' }],
      [tank, { type: 'layBed', bed: 'mud' as 'sand' }],
    ];
    for (const [state, action] of refused) expect(applyAction(state, action), JSON.stringify(action)).toMatchObject({ state, outcome: 'refused' });
  });

  it('finds nothing to do for the bed there already, or with no piece to reset', () => {
    const bare = createSimulation({ tankCapacity: 4 }, 1);
    expect(applyAction(tank, { type: 'layBed', bed: 'gravel' })).toMatchObject({ state: tank, outcome: 'idle' });
    expect(applyAction(bare, { type: 'resetHardscape' })).toMatchObject({ state: bare, outcome: 'idle' });
  });
});
