import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { stockHeld, STOCKS } from './resources/index.js';
import { createSimulation } from '../create-simulation.js';
import { LEAN } from '../tests/organics.js';
import { moveBy, moveTo } from './acts.js';
import { NO_ORGANICS, atRecipe, portion, scaleOrganics, sumOrganics } from '../base/organics.js';

const tank = produce(createSimulation({ tankCapacity: 50 }), (draft) => {
  draft.resources.waste = atRecipe(2);
});

describe('what an act moves', () => {
  it('is booked where a pool keeps its weight and changes its make-up', () => {
    const lean = portion(LEAN, 2);
    const { transfers } = moveTo('feed', tank, { waste: lean });
    expect(transfers.map(({ delta }) => delta)).toEqual([sumOrganics(lean, scaleOrganics(atRecipe(2), -1))]);
  });

  it('is no transfer where nothing changed', () => {
    expect(moveTo('feed', tank, { waste: atRecipe(2), nitrate: 0 }).transfers).toEqual([]);
  });

  it('stops at a bound of its stock and hands back the rest, and is trimmed where rounding alone put it there', () => {
    const { max } = STOCKS.temperature.bounds;
    const past = [
      moveTo('topOff', tank, { temperature: max + 1 }),
      moveTo('topOff', tank, { water: 51 }),
      moveBy('dose', tank, { nitrate: -1 }),
      moveBy('feed', tank, { waste: atRecipe(-3) }),
    ];
    expect(past.map(({ faults }) => faults.map(({ resource, cause, part, past: over }) => [resource, cause, part, typeof over === 'number' ? over : over.grams]))).toEqual([
      [['temperature', 'keeper', 'topOff', 1]],
      [['water', 'keeper', 'topOff', 1]],
      [['nitrate', 'keeper', 'dose', -1]],
      [['waste', 'keeper', 'feed', -1]],
    ]);
    expect(past.map(({ state }, i) => stockHeld(state, (['temperature', 'water', 'nitrate', 'waste'] as const)[i]!))).toEqual([max, 50, 0, NO_ORGANICS]);

    const trimmed = moveTo('topOff', tank, { temperature: max * (1 + 1e-15) });
    expect([trimmed.state.resources.temperature, trimmed.faults]).toEqual([max, []]);
    const emptied = moveBy('feed', tank, { waste: atRecipe(-2 * (1 + 1e-15)) });
    expect([emptied.state.resources.waste, emptied.faults]).toEqual([NO_ORGANICS, []]);
  });
});
