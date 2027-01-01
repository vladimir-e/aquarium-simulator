import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { STOCKS } from '../resources/index.js';
import { createSimulation } from '../create-simulation.js';
import { LEAN } from '../tests/organics.js';
import { moveBy, moveTo } from './acts.js';
import { NO_ORGANICS, atRecipe, portion, scaleOrganics, sumOrganics } from './organics.js';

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

  it('throws past a bound of its stock, and is trimmed where rounding alone put it there', () => {
    const { max } = STOCKS.temperature.bounds;
    expect(() => moveTo('topOff', tank, { temperature: max + 1 })).toThrow(RangeError);
    expect(() => moveTo('topOff', tank, { water: 51 })).toThrow(RangeError);
    expect(() => moveBy('dose', tank, { nitrate: -1 })).toThrow(RangeError);
    expect(() => moveBy('feed', tank, { waste: atRecipe(-3) })).toThrow(RangeError);
    expect(moveTo('topOff', tank, { temperature: max * (1 + 1e-15) }).state.resources.temperature).toBe(max);
    expect(moveBy('feed', tank, { waste: atRecipe(-2 * (1 + 1e-15)) }).state.resources.waste).toEqual(NO_ORGANICS);
  });
});
