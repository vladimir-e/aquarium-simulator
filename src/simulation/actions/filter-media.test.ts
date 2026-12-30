import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { applyAction } from './index.js';
import { filterClean, mediaSwap } from './filter-media.js';
import type { RinseWater } from './types.js';
import { createSimulation, type SimulationState } from '../state.js';

const running = (): SimulationState =>
  produce(createSimulation({ tankCapacity: 100, filter: { enabled: true, type: 'hob' } }), (draft) => {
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
  it('take each guild alike and touch nothing but the media’s stocks', () => {
    const state = running();
    for (const action of [
      { type: 'filterClean', water: 'tap' },
      { type: 'mediaSwap', share: 0.3 },
    ] as const) {
      const after = applyAction(state, action).state;
      expect(after.resources.mediaNob / 400).toBeCloseTo(kept(after), 12);
      const { mediaComammox, mediaNob } = state.resources;
      expect({ ...after, logs: state.logs, resources: { ...after.resources, mediaComammox, mediaNob } }).toEqual(state);
    }
  });
});
