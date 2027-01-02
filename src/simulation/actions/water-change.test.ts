import { describe, it, expect } from 'vitest';
import { nonFinitePaths } from '../../leaves.js';
import { bloomCoverage } from '../algae/index.js';
import { bloomAt } from '../tests/blooms.js';
import { produce } from 'immer';
import { waterChange } from './water-change.js';
import { logText } from '../core/logging.js';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { getDgh, getDkh, getGhMass, getKhMass } from '../resources/helpers.js';
import type { Handled, WaterChangeAction } from './types.js';
import { NO_ORGANICS, portion, scaleOrganics } from '../core/organics.js';
import { LEAN, organicsCloseTo } from '../tests/organics.js';

const DISSOLVED = ['ammonia', 'nitrite', 'nitrate', 'phosphate', 'potassium', 'iron', 'oxygenOwed'] as const;

function tank({
  water = 100,
  temperature = 26,
  tap = 20,
}: { water?: number; temperature?: number; tap?: number } = {}): SimulationState {
  return produce(
    createSimulation({ tankCapacity: 100, initialTemperature: temperature, tapWaterTemperature: tap }),
    (draft) => {
      draft.resources.water = water;
      DISSOLVED.forEach((resource, i) => {
        draft.resources[resource] = 10 * (i + 1);
      });
    }
  );
}

const change = (state: SimulationState, amount: number): Handled =>
  waterChange(state, { type: 'waterChange', amount } as WaterChangeAction);

describe('waterChange', () => {
  it('leaves the KH as it was under water harder than any number, and hands all of it back', () => {
    const before = tank();
    const { state, faults } = waterChange(before, { type: 'waterChange', amount: 0.5, tapKh: 1e308 });
    expect(state.resources.kh).toBe(before.resources.kh);
    expect(faults).toContainEqual({ resource: 'kh', past: Infinity, bound: null, cause: 'keeper', part: 'waterChange' });
    expect(nonFinitePaths(state.resources)).toEqual([]);
  });

  it.each([0.1, 0.25, 0.4, 0.9, 1])('removes %d of every dissolved mass', (amount) => {
    const before = tank();
    const after = change(before, amount).state;

    for (const resource of DISSOLVED) {
      expect(after.resources[resource]).toBeCloseTo(before.resources[resource] * (1 - amount), 10);
    }
  });

  it.each([0.1, 0.5, 1])('carries %d of the green water out with the water, and leaves the film on the glass', (amount) => {
    const before = produce(tank(), (draft) => {
      draft.algae.greenWater = bloomAt(draft, 'greenWater', 60, 80);
      draft.algae.film = bloomAt(draft, 'film', 40, 90);
    });
    const after = change(before, amount).state;

    expect(bloomCoverage(after, 'greenWater')).toBeCloseTo(60 * (1 - amount), 9);
    expect(after.algae.greenWater.condition).toBe(80);
    expect(after.algae.film).toEqual(before.algae.film);
  });

  it('moves KH toward the tap by the share changed, from either side', () => {
    const at = (dkh: number): SimulationState =>
      produce(tank(), (draft) => {
        draft.environment.tapKh = 5;
        draft.resources.water = 100;
        draft.resources.kh = getKhMass(dkh, 100);
      });
    const after = (dkh: number, amount: number): number => {
      const { resources } = change(at(dkh), amount).state;
      return getDkh(resources.kh, resources.water);
    };

    expect(after(1, 0.25)).toBeCloseTo(1 + 0.25 * (5 - 1), 10);
    expect(after(9, 0.5)).toBeCloseTo(9 + 0.5 * (5 - 9), 10);
    expect(after(1, 1)).toBeCloseTo(5, 10);
  });

  it('dilutes GH toward the tap by the share changed', () => {
    const state = produce(tank(), (draft) => {
      draft.environment.tapGh = 3;
      draft.resources.gh = getGhMass(11, 100);
    });
    const { resources } = change(state, 0.4).state;

    expect(getDgh(resources.gh, resources.water)).toBeCloseTo(11 + 0.4 * (3 - 11), 10);
  });

  it('refills to capacity and blends in the tap temperature by volume', () => {
    const after = change(tank({ water: 90, temperature: 26, tap: 20 }), 0.25).state;
    const kept = 90 * 0.75;

    expect(after.resources.water).toBe(100);
    expect(after.resources.temperature).toBeCloseTo((kept * 26 + (100 - kept) * 20) / 100, 10);
  });

  it('removes a share of the water there is, then tops the tank up', () => {
    const before = tank({ water: 20 });
    const after = change(before, 0.25).state;

    expect(after.resources.water).toBe(100);
    expect(after.resources.nitrate).toBeCloseTo(before.resources.nitrate * 0.75, 10);
  });

  it('logs the KH of the water it was filled with: the tap’s, or its own', () => {
    const before = tank();
    const filledAt = (tapKh?: number): unknown => waterChange(before, { type: 'waterChange', amount: 0.25, tapKh }).state.logs.at(-1);
    expect(filledAt()).toMatchObject({ event: 'water-changed', tapKh: before.environment.tapKh });
    expect(filledAt(17)).toMatchObject({ event: 'water-changed', tapKh: 17 });
  });

  it('logs and reports the share and both volumes', () => {
    const result = change(tank({ water: 90 }), 0.25);
    const log = result.state.logs.find((l) => l.source === 'user' && l.message.includes('Water change'));

    for (const text of [logText(log!), result.message]) {
      expect(text).toContain('25%');
      expect(text).toContain('removed 22.5 L');
      expect(text).toContain('added 32.5 L');
    }
  });

  it('leaves the bed alone unless asked to vacuum it, and vacuums its content pro rata', () => {
    const mulm = portion(LEAN, 2);
    const before = produce(tank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.equipment.substrate.organicReserve = mulm;
    });
    expect(change(before, 0.25).state.equipment.substrate.organicReserve).toEqual(mulm);

    const vacuumed = waterChange(before, { type: 'waterChange', amount: 0.25, vacuum: 0.3 });
    expect(vacuumed.state.equipment.substrate.organicReserve).toEqual(organicsCloseTo(scaleOrganics(mulm, 0.7)));
    expect(vacuumed.message).toContain('vacuumed 30%');
  });

  it('leaves the bed’s nutrient store alone, vacuumed or not', () => {
    const before = produce(tank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.equipment.substrate.nutrients = { nitrate: 400, phosphate: 60, potassium: 200, iron: 10 };
    });
    for (const vacuum of [undefined, 0.3]) {
      const result = waterChange(before, { type: 'waterChange', amount: 0.5, vacuum });
      expect(result.state.equipment.substrate.nutrients).toEqual(before.equipment.substrate.nutrients);
    }
  });

  it('claims no mulm from a bare bottom or a bed with none left', () => {
    const bare = tank();
    const spent = produce(tank(), (draft) => {
      draft.equipment.substrate.type = 'gravel';
      draft.equipment.substrate.organicReserve = NO_ORGANICS;
    });
    expect(bare.equipment.substrate.type).toBe('none');

    for (const before of [bare, spent]) {
      const result = waterChange(before, { type: 'waterChange', amount: 0.25, vacuum: 0.3 });
      expect(result.message).not.toContain('vacuumed');
      expect(result.state.equipment.substrate.organicReserve).toEqual(before.equipment.substrate.organicReserve);
    }
  });

  it.each([-0.1, 1.5, Number.NaN])('refuses a vacuum share of %d', (vacuum) => {
    const before = tank();
    expect(waterChange(before, { type: 'waterChange', amount: 0.25, vacuum }).state).toBe(before);
  });

  it('leaves an empty tank alone', () => {
    const empty = tank({ water: 0 });
    const result = change(empty, 0.25);

    expect(result.state).toBe(empty);
    expect(result.message).toBe('No water to change');
  });

  it.each([0, -0.5, 1.5, NaN])('refuses a fraction of %d', (amount) => {
    const state = tank();
    const result = change(state, amount);

    expect(result.state).toBe(state);
    expect(result.message).toBe('Invalid water change amount');
  });
});
