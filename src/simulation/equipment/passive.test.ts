import { describe, it, expect } from 'vitest';
import { bloomAt } from '../tests/blooms.js';
import { produce } from 'immer';
import { colonisableSurface, calculatePassiveResources, settlePassiveResources, type PassiveResourceValues } from './passive.js';
import { WATER_ATTENUATION_PER_CM } from '../algae/light-loss.js';
import { getSubstrateSurface } from './substrate.js';
import { createSimulation, type SimulationConfig } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { calculateTankHeight } from '../core/geometry.js';
import { calculateParAtDepth } from './light.js';
import { FILTER_SURFACE, getFilterFlow } from './filter.js';
import { POWERHEAD_FLOW_LPH } from './powerhead.js';
import { calculateHardscapeTotalSurface, createHardscapeItem, type HardscapeItem } from './hardscape.js';
import { waterExtinction } from '../algae/index.js';

const passive = (state: SimulationState): PassiveResourceValues =>
  calculatePassiveResources(state);

const bare: SimulationConfig = {
  tankCapacity: 100,
  filter: { enabled: false },
  substrate: { type: 'none' },
  powerhead: { enabled: false },
};

const tank = (overrides: Partial<SimulationConfig> = {}): SimulationState =>
  createSimulation({ ...bare, ...overrides });

describe('calculatePassiveResources', () => {
  describe('surface', () => {
    it('gives a bare tank its glass', () => {
      const { surface } = passive(tank());
      expect(surface).toBeGreaterThan(0);
      expect(Number.isInteger(surface)).toBe(true);
    });

    it('adds the hardscape to the glass, and leaves the bed’s grains and the filter media apart', () => {
      const items: HardscapeItem[] = [
        createHardscapeItem('1', 'neutral_rock'),
        createHardscapeItem('2', 'driftwood'),
      ];
      const full = tank({
        filter: { enabled: true, type: 'hob' },
        substrate: { type: 'sand' },
        hardscape: { items },
      });

      expect(passive(full).surface).toBe(
        passive(tank()).surface +
          calculateHardscapeTotalSurface(items)
      );
    });

    it('counts the media with the tank’s own, filter running or not', () => {
      for (const enabled of [true, false]) {
        const state = tank({ filter: { enabled, type: 'canister' } });
        expect(colonisableSurface(state)).toBe(
          passive(state).surface +
            getSubstrateSurface(state.equipment.substrate.type, state.tank.capacity) +
            FILTER_SURFACE.canister
        );
      }
    });
  });

  describe('flow', () => {
    it('sums the filter and powerhead that are running', () => {
      expect(
        passive(
          tank({
            filter: { enabled: true, type: 'canister' },
            powerhead: { enabled: true, flowRateGPH: 600 },
          })
        ).flow
      ).toBe(getFilterFlow('canister', 100) + POWERHEAD_FLOW_LPH[600]);
    });

    it('counts nothing for disabled devices', () => {
      expect(
        passive(
          tank({
            filter: { enabled: false, type: 'hob' },
            powerhead: { enabled: false, flowRateGPH: 850 },
          })
        ).flow
      ).toBe(0);
    });
  });

  describe('light', () => {
    const atSubstrate = (capacity: number, surfacePar: number): number =>
      calculateParAtDepth(surfacePar, calculateTankHeight(capacity), WATER_ATTENUATION_PER_CM);

    const lit = (
      tick: number,
      light: Partial<SimulationState['equipment']['light']> = {},
      capacity = 100
    ): number =>
      passive(
        produce(tank({ tankCapacity: capacity }), (draft) => {
          draft.tick = tick;
          Object.assign(draft.equipment.light, light);
        })
      ).light;

    it('lands the fixture attenuated to the substrate while scheduled', () => {
      const light = lit(10, { par: 150, schedule: { startHour: 8, duration: 10 } });
      expect(light).toBeCloseTo(atSubstrate(100, 150), 10);
      expect(light).toBeLessThan(150);
    });

    it('lands through the green water standing in the column, and not through the film on the glass', () => {
      const bloomed = (greenWater: number, film: number): number =>
        passive(
          produce(tank(), (draft) => {
            draft.tick = 10;
            draft.algae.greenWater = bloomAt(draft, 'greenWater', greenWater);
            draft.algae.film = bloomAt(draft, 'film', film);
          })
        ).light;
      const green = produce(tank(), (draft) => void (draft.algae.greenWater = bloomAt(draft, 'greenWater', 50)));
      const { light } = green.equipment;

      expect(bloomed(50, 0)).toBeCloseTo(
        calculateParAtDepth(light.par, calculateTankHeight(100), waterExtinction(green)),
        10
      );
      expect(bloomed(50, 0)).toBeLessThan(bloomed(0, 0));
      expect(bloomed(0, 90)).toBe(bloomed(0, 0));
    });

    it('is dark when disabled or off schedule', () => {
      expect(lit(10, { enabled: false })).toBe(0);
      expect(lit(20, { schedule: { startHour: 8, duration: 10 } })).toBe(0);
    });

    it('reads the hour of day off the tick, across days and midnight', () => {
      const overnight = { par: 50, schedule: { startHour: 22, duration: 8 } };
      expect(lit(23, overnight)).toBeCloseTo(atSubstrate(100, 50), 10);
      expect(lit(24 + 2, overnight)).toBeCloseTo(atSubstrate(100, 50), 10);
      expect(lit(48 + 10, overnight)).toBe(0);
    });

    it('lands the same fixture harder on a shallow tank than a deep one', () => {
      const at = (capacity: number): number => lit(10, { par: 90 }, capacity);

      expect(at(20)).toBeGreaterThan(at(40));
      expect(at(40)).toBeGreaterThan(at(150));
      expect(at(150)).toBeGreaterThan(at(300));
    });
  });
});

describe('settlePassiveResources', () => {
  it('leaves a new tank as it stands, though hour zero rewrites its whole day', () => {
    const state = createSimulation({
      tankCapacity: 100,
      light: { enabled: true, par: 90, schedule: { startHour: 0, duration: 12 } },
    });

    expect(settlePassiveResources(state)).toBe(state);
  });
});
