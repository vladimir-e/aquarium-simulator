import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { applyAction } from './index.js';
import { filterClean, mediaSwap } from './filter-media.js';
import { filterFlow } from '../equipment/filter.js';
import type { RinseWater } from './types.js';
import { ofFood } from '../tests/organics.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';

const running = (): SimulationState =>
  produce(createSimulation({ tankCapacity: 100, filter: { enabled: true, type: 'hob' } }), (draft) => {
    draft.equipment.filter.debris = ofFood(10);
    draft.equipment.filter.septic = ofFood(1);
    Object.assign(draft.resources, { surfaceComammox: 1000, surfaceNob: 500, bedComammox: 100, bedNob: 50, mediaComammox: 800, mediaNob: 400 });
  });

const kept = (state: SimulationState): number => state.resources.mediaComammox / 800;

describe('filterClean', () => {
  it('leaves some of the media’s colony in either water, and less of it in tap', () => {
    const tank = kept(filterClean(running(), { type: 'filterClean', water: 'tank' }).state);
    const tap = kept(filterClean(running(), { type: 'filterClean', water: 'tap' }).state);
    expect(tap).toBeGreaterThan(0);
    expect(tap).toBeLessThan(tank);
    expect(tank).toBeLessThan(1);
  });

  it('refuses any other water, or none named', () => {
    const state = running();
    for (const water of ['bleach', undefined]) {
      expect(filterClean(state, { type: 'filterClean', water: water as RinseWater }).state).toBe(state);
    }
  });
});

describe('mediaSwap', () => {
  it('leaves the share of the colony on the media it left in', () => {
    for (const share of [0.25, 0.5, 1]) {
      expect(kept(mediaSwap(running(), { type: 'mediaSwap', share }).state)).toBeCloseTo(1 - share, 12);
    }
    expect(kept(mediaSwap(running(), { type: 'mediaSwap' }).state)).toBe(0);
  });

  it('refuses a share that is no share', () => {
    const state = running();
    for (const share of [0, -1, 1.5, NaN]) expect(mediaSwap(state, { type: 'mediaSwap', share }).state).toBe(state);
  });
});

describe('both', () => {
  it('take each guild alike, bring the flow back up, and touch nothing but what the filter holds', () => {
    const state = running();
    for (const action of [
      { type: 'filterClean', water: 'tap' },
      { type: 'mediaSwap', share: 0.3 },
    ] as const) {
      const after = applyAction(state, action).state;
      expect(after.resources.mediaNob / 400).toBeCloseTo(kept(after), 12);
      const { mediaComammox, mediaNob } = state.resources;
      const { debris, septic } = after.equipment.filter;
      expect(debris.grams).toBeLessThan(10);
      expect(septic.grams).toBe(0);
      expect(filterFlow(after.equipment.filter, 100)).toBeGreaterThan(filterFlow(state.equipment.filter, 100));
      const { filter } = state.equipment;
      const { flow } = state.resources;
      expect({
        ...after,
        logs: state.logs,
        equipment: { ...after.equipment, filter },
        resources: { ...after.resources, mediaComammox, mediaNob, flow },
      }).toEqual(state);
    }
  });
});
