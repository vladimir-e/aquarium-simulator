import { describe, expect, it } from 'vitest';
import { applyAction } from './index.js';
import type { Action } from './types.js';
import { createSimulation, type SimulationState } from '../state.js';
import { rescape, resetHardscape } from '../equipment/index.js';

const tank = createSimulation({ tankCapacity: 4, substrate: { type: 'gravel' }, hardscape: { items: [{ id: 'rock', type: 'neutral_rock' }] } }, 1);
const act = (state: SimulationState, action: Action): SimulationState => applyAction(state, action).state;
const wood = (id: string): Action => ({ type: 'placeHardscape', item: { id, type: 'driftwood' } });

const logged = (state: SimulationState): string[] => state.logs.slice(tank.logs.length).map(({ message }) => message);

describe('building', () => {
  it('does what the equipment says each move costs, and logs it', () => {
    const placed = act(tank, wood('wood'));
    expect(placed.equipment.hardscape.items.map(({ id }) => id)).toEqual(['rock', 'wood']);
    const lifted = act(placed, { type: 'liftHardscape', id: 'rock' });
    expect(lifted.equipment.hardscape.items.map(({ id }) => id)).toEqual(['wood']);
    const reset = act(lifted, { type: 'resetHardscape' });
    expect(reset.equipment).toEqual(resetHardscape(lifted).equipment);
    const laid = act(reset, { type: 'layBed', bed: 'aqua_soil' });
    expect(laid.equipment).toEqual(rescape(reset, 'aqua_soil').equipment);
    expect(logged(laid)).toEqual([
      'Placed hardscape: driftwood',
      'Lifted hardscape out: neutral rock',
      'Lifted 1 piece(s) of hardscape and set them back fresh',
      'Changed the bed: gravel → aqua soil',
    ]);
  });

  it('refuses what the tank cannot take or does not have', () => {
    const full = act(tank, wood('wood'));
    expect(full.equipment.hardscape.items).toHaveLength(full.tank.hardscapeSlots);
    const refused: [SimulationState, Action][] = [
      [full, wood('more')],
      [tank, wood('rock')],
      [tank, { type: 'placeHardscape', item: { id: 'x', type: 'lava' as 'driftwood' } }],
      [tank, { type: 'liftHardscape', id: 'gone' }],
      [tank, { type: 'layBed', bed: 'gravel' }],
      [tank, { type: 'layBed', bed: 'mud' as 'sand' }],
      [createSimulation({ tankCapacity: 4 }, 1), { type: 'resetHardscape' }],
    ];
    for (const [state, action] of refused) expect(act(state, action), JSON.stringify(action)).toBe(state);
  });
});
