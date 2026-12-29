import { describe, it, expect } from 'vitest';
import { bloomCoverage } from '../algae/index.js';
import { bloomAt } from '../tests/blooms.js';
import { produce } from 'immer';
import { waterChange } from './water-change.js';
import { topOff } from './top-off.js';
import { logText } from '../core/logging.js';
import { createSimulation, type SimulationState } from '../state.js';
import { getDgh, getDkh, getGhMass, getKhMass } from '../resources/helpers.js';
import type { ActionResult, WaterChangeAction } from './types.js';
import { NO_ORGANICS, portion, scaleOrganics } from '../core/organics.js';
import { LEAN, organicsCloseTo } from '../tests/organics.js';

const DISSOLVED = ['ammonia', 'nitrite', 'nitrate', 'phosphate', 'potassium', 'iron'] as const;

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

const change = (state: SimulationState, amount: number): ActionResult =>
  waterChange(state, { type: 'waterChange', amount } as WaterChangeAction);

describe('waterChange', () => {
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

describe('the hardness ledger across evaporation, top-off and a water change', () => {
  const TAP = { kh: 5, gh: 7 };
  const CAPACITY = 100;
  const fresh = (): SimulationState => createSimulation({ tankCapacity: CAPACITY, tapKh: TAP.kh, tapGh: TAP.gh });
  const evaporate = (state: SimulationState, liters: number): SimulationState =>
    produce(state, (draft) => {
      draft.resources.water -= liters;
    });
  const degrees = ({ resources }: SimulationState): { kh: number; gh: number } => ({
    kh: getDkh(resources.kh, resources.water),
    gh: getDgh(resources.gh, resources.water),
  });

  it('leaves a full tank of tap water exactly as it was', () => {
    const before = fresh();
    const after = waterChange(before, { type: 'waterChange', amount: 0.3 }).state;

    expect(after.resources.kh).toBeCloseTo(before.resources.kh, 8);
    expect(after.resources.gh).toBeCloseTo(before.resources.gh, 8);
  });

  it('balances: what the tank holds after is what it held, less the water out, plus the tap in', () => {
    const low = evaporate(fresh(), 12);
    const amount = 0.25;
    const out = low.resources.water * amount;
    const refill = CAPACITY - (low.resources.water - out);
    const { resources } = waterChange(low, { type: 'waterChange', amount }).state;

    expect(resources.kh).toBeCloseTo(
      low.resources.kh - (low.resources.kh / low.resources.water) * out + getKhMass(TAP.kh, refill),
      8
    );
    expect(resources.gh).toBeCloseTo(
      low.resources.gh - (low.resources.gh / low.resources.water) * out + getGhMass(TAP.gh, refill),
      8
    );
  });

  it('gains exactly the tap’s minerals in the litres that evaporated, whoever refills them', () => {
    const start = fresh();
    const toppedOff = topOff(evaporate(start, 12)).state;

    expect(toppedOff.resources.kh - start.resources.kh).toBeCloseTo(getKhMass(TAP.kh, 12), 8);
    expect(toppedOff.resources.gh - start.resources.gh).toBeCloseTo(getGhMass(TAP.gh, 12), 8);
  });

  it('ends the same whether the keeper tops off first or lets the change do the refilling', () => {
    const low = evaporate(fresh(), 12);
    const change: WaterChangeAction = { type: 'waterChange', amount: 0.25 };
    const direct = waterChange(low, change).state;
    const viaTopOff = waterChange(topOff(low).state, change).state;

    expect(degrees(direct).kh).toBeGreaterThan(TAP.kh);
    expect(degrees(viaTopOff).kh).toBeGreaterThan(TAP.kh);
    expect(direct.resources.kh).toBeCloseTo(viaTopOff.resources.kh, 8);
    expect(direct.resources.gh).toBeCloseTo(viaTopOff.resources.gh, 8);
  });

  it('settles a topped-off tank where the tap’s creep meets the share each change takes out', () => {
    const evaporated = 0.02;
    const amount = 0.25;
    let state = fresh();
    for (let week = 0; week < 200; week++) {
      state = topOff(evaporate(state, CAPACITY * evaporated)).state;
      state = waterChange(state, { type: 'waterChange', amount }).state;
    }
    const excess = (evaporated * (1 - amount)) / amount;

    expect(degrees(state).kh).toBeCloseTo(TAP.kh * (1 + excess), 8);
    expect(degrees(state).gh).toBeCloseTo(TAP.gh * (1 + excess), 8);
  });
});
