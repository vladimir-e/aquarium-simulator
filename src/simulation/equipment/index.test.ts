import { describe, it, expect } from 'vitest';
import { bloomAt } from '../tests/blooms.js';
import { addOrganics, NO_ORGANICS, portion, scaleOrganics } from '../core/organics.js';
import { LEAN, organicsCloseTo } from '../tests/organics.js';
import { produce } from 'immer';
import {
  calculateSurface,
  colonisableSurface,
  swapFilter,
  disturbBed,
  liftHardscape,
  placeHardscape,
  rescape,
  resetHardscape,
  calculatePassiveResources,
  processEquipment,
  settlePassiveResources,
  type PassiveResourceValues,
} from './index.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { getSubstrateSurface } from './substrate.js';
import { createSimulation, type SimulationState, type SimulationConfig } from '../state.js';
import { calculateFloorArea, calculateTankHeight } from '../core/geometry.js';
import { calculateParAtDepth } from './light.js';
import { opticsDefaults } from '../config/optics.js';
import { FILTER_SURFACE, getFilterFlow } from './filter.js';
import { POWERHEAD_FLOW_LPH } from './powerhead.js';
import { calculateHardscapeTotalSurface, createHardscapeItem, type HardscapeItem } from './hardscape.js';
import { ALGAE, ALGAE_KINDS, placeShare, waterExtinction } from '../algae/index.js';
import { bloomsTissue, kindTissue } from '../tests/blooms.js';

const passive = (state: SimulationState): PassiveResourceValues =>
  calculatePassiveResources(state, opticsDefaults);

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
      calculateParAtDepth(surfacePar, calculateTankHeight(capacity), opticsDefaults.waterAttenuationPerCm);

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
        calculateParAtDepth(light.par, calculateTankHeight(100), waterExtinction(green, opticsDefaults)),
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

    expect(settlePassiveResources(state, opticsDefaults)).toBe(state);
  });
});

describe('rescape', () => {
  const coated = (): SimulationState =>
    produce(
      createSimulation({
        tankCapacity: 100,
        substrate: { type: 'gravel' },
        hardscape: { items: [createHardscapeItem('rock', 'neutral_rock')] },
      }),
      (draft) => {
        draft.resources.surfaceComammox = 1000;
        draft.resources.bedComammox = 400;
        for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 40, 80);
      }
    );

  it('lays the new bed in and takes the colony in the old one and on its top out with it', () => {
    const state = coated();
    const swapped = rescape(state, 'sand');

    expect(swapped.equipment.substrate.type).toBe('sand');
    expect(swapped.resources.bedComammox).toBe(0);
    expect(swapped.resources.surfaceComammox).toBeCloseTo(1000 * (1 - calculateFloorArea(100) / calculateSurface(state)), 9);
  });

  it('takes the floor’s share of every bloom out with the bed, keeping what the rest of its habitat holds', () => {
    const state = coated();
    const swapped = rescape(state, 'sand');

    for (const kind of ALGAE_KINDS) {
      const floor = placeShare(ALGAE[kind].habitat, 'floor', state);
      expect(kindTissue(swapped, kind)).toBeCloseTo(kindTissue(state, kind) * (1 - floor), 12);
      expect(swapped.algae[kind].condition).toBe(80);
    }
    expect(bloomsTissue(swapped)).toBeLessThan(bloomsTissue(state));
  });

  it('leaves a bed of the same type where it is', () => {
    const state = coated();
    expect(rescape(state, 'gravel')).toBe(state);
  });
});

describe('swapFilter', () => {
  const running = (): SimulationState =>
    produce(createSimulation({ tankCapacity: 100, filter: { enabled: true, type: 'hob' } }), (draft) => {
      Object.assign(draft.resources, { surfaceComammox: 1000, surfaceNob: 500, mediaComammox: 800, mediaNob: 400 });
    });

  it('takes the media’s colony out with the old filter and leaves the tank’s own', () => {
    const { equipment, resources } = swapFilter(running(), 'canister');
    expect(equipment.filter.type).toBe('canister');
    expect(resources).toMatchObject({ surfaceComammox: 1000, surfaceNob: 500, mediaNitrosomonas: 0, mediaComammox: 0, mediaNob: 0 });
  });

  it('settles the flow and air the new filter drives', () => {
    const state = running();
    const swapped = swapFilter(state, 'sponge');
    const { flow, airFlow } = calculatePassiveResources(swapped, DEFAULT_CONFIG.optics);
    expect(swapped.resources).toMatchObject({ flow, airFlow });
    expect(swapped.resources.flow).not.toBe(state.resources.flow);
    expect(state.resources.airFlow).toBe(0);
    expect(swapped.resources.airFlow).toBeGreaterThan(0);
  });

  it('leaves a filter of the same type where it is', () => {
    const state = running();
    expect(swapFilter(state, 'hob')).toBe(state);
  });
});

describe('disturbBed', () => {
  const settled = (): SimulationState =>
    produce(createSimulation({ tankCapacity: 100, substrate: { type: 'aqua_soil' } }), (draft) => {
      draft.resources.surfaceComammox = 1000;
      draft.resources.surfaceNob = 500;
      draft.resources.bedComammox = 400;
      draft.resources.bedNob = 200;
      draft.resources.waste = NO_ORGANICS;
      draft.equipment.substrate.organicReserve = portion(LEAN, 2);
    });
  const disturbed = (state: SimulationState, share: number): SimulationState =>
    produce(state, (draft) => disturbBed(draft, share));

  it('moves that share of the bed’s organics into the water, its content pro rata, conserving them', () => {
    const state = settled();
    const after = disturbed(state, 0.25);
    const reserve = state.equipment.substrate.organicReserve;

    expect(after.resources.waste).toEqual(organicsCloseTo(scaleOrganics(reserve, 0.25)));
    expect(addOrganics(after.equipment.substrate.organicReserve, after.resources.waste)).toEqual(organicsCloseTo(reserve));
  });

  it('scrapes that share of the colony in the bed and on its top, and nothing off the walls', () => {
    const state = settled();
    const floor = calculateFloorArea(100) / calculateSurface(state);
    const after = disturbed(state, 0.25).resources;

    expect(after.bedComammox).toBeCloseTo(300, 9);
    expect(after.bedNob).toBeCloseTo(150, 9);
    expect(after.surfaceComammox).toBeCloseTo(1000 * (1 - 0.25 * floor), 9);
    expect(after.surfaceNob).toBeCloseTo(500 * (1 - 0.25 * floor), 9);
    expect(disturbed(state, 1).resources.bedComammox).toBe(0);
  });

  it('scrapes nothing off a bare floor', () => {
    const bare = produce(createSimulation({ tankCapacity: 100 }), (draft) => void (draft.resources.surfaceComammox = 1000));
    expect(disturbed(bare, 1).resources.surfaceComammox).toBe(1000);
  });

  it('leaves the tank as it was for a share of nothing', () => {
    const state = settled();
    expect(disturbed(state, 0)).toEqual(state);
  });

  it('never stirs more than the whole bed', () => {
    const state = settled();
    expect(disturbed(state, Infinity)).toEqual(disturbed(state, 1));
    expect(disturbed(state, -1)).toEqual(state);
  });
});

describe('hardscape moves', () => {
  const scaped = (): SimulationState =>
    produce(
      createSimulation({
        tankCapacity: 100,
        substrate: { type: 'gravel' },
        hardscape: { items: [createHardscapeItem('rock', 'neutral_rock')] },
      }),
      (draft) => {
        draft.resources.surfaceComammox = 1000;
      }
    );

  it('sets a piece sterile and grows the surface by its own', () => {
    const state = scaped();
    const placed = placeHardscape(state, createHardscapeItem('wood', 'driftwood'));

    expect(placed.resources.surfaceComammox).toBe(1000);
    expect(placed.resources.surface).toBe(calculateSurface(placed));
    expect(placed.resources.surface).toBeGreaterThan(calculateSurface(state));
  });

  it('refuses a piece the tank has no slot for', () => {
    const full = produce(scaped(), (draft) => void (draft.tank.hardscapeSlots = 1));
    expect(placeHardscape(full, createHardscapeItem('wood', 'driftwood'))).toBe(full);
  });

  it('lifts a piece with its biofilm and stirs one slot of the bed', () => {
    const state = produce(scaped(), (draft) => void (draft.equipment.substrate.organicReserve = portion(LEAN, 5)));
    const stirred = calculateFloorArea(100) / state.tank.hardscapeSlots / calculateSurface(createSimulation({ tankCapacity: 100 }));
    const lifted = liftHardscape(state, 'rock');

    expect(lifted.equipment.hardscape.items).toEqual([]);
    expect(lifted.resources.surface).toBe(calculateSurface(lifted));
    expect(lifted.resources.surfaceComammox).toBeCloseTo(
      1000 * (lifted.resources.surface / calculateSurface(state)) * (1 - stirred),
      9
    );
    expect(lifted.resources.waste.grams).toBeGreaterThan(state.resources.waste.grams);
  });

  it('stirs no bed on a tank with no slots', () => {
    const state = produce(scaped(), (draft) => void (draft.tank.hardscapeSlots = 0));
    const lifted = liftHardscape(state, 'rock');

    expect(Number.isFinite(lifted.resources.surfaceComammox)).toBe(true);
    expect(lifted.equipment.substrate.organicReserve).toBe(state.equipment.substrate.organicReserve);
  });

  it('lifts nothing for an unknown id', () => {
    const state = scaped();
    expect(liftHardscape(state, 'missing')).toBe(state);
  });

  const crowded = (pieces: number, slots: number): SimulationState =>
    produce(scaped(), (draft) => {
      draft.tank.hardscapeSlots = slots;
      draft.equipment.hardscape.items = Array.from({ length: pieces }, (_, i) =>
        createHardscapeItem(`rock-${i}`, i === 0 ? 'driftwood' : 'neutral_rock')
      );
      draft.equipment.hardscape.items[0]!.tannins = 0;
      draft.resources.surface = calculateSurface(draft);
    });

  it('stirs one slot of the bed as it stood for each piece lifted together', () => {
    const state = crowded(4, 8);
    const reserve = state.equipment.substrate.organicReserve;
    const lifted = liftHardscape(state, 'rock-0', 'rock-1', 'rock-2');

    expect(lifted.equipment.hardscape.items.map((i) => i.id)).toEqual(['rock-3']);
    expect(lifted.equipment.substrate.organicReserve).toEqual(organicsCloseTo(scaleOrganics(reserve, 1 - 3 / 8)));
  });

  it('sets every piece back fresh, stirring the whole bed they sat on', () => {
    const state = crowded(8, 8);
    const reset = resetHardscape(state);

    expect(reset.equipment.hardscape.items).toEqual(
      state.equipment.hardscape.items.map((i) => createHardscapeItem(i.id, i.type))
    );
    expect(reset.equipment.hardscape.items[0]!.tannins).toBeGreaterThan(0);
    expect(reset.equipment.substrate.organicReserve).toEqual(NO_ORGANICS);
    expect(reset.resources.surface).toBe(calculateSurface(reset));
    expect(reset.resources.surfaceComammox).toBeLessThan(state.resources.surfaceComammox);
  });

  it('takes the lifted pieces’ share of every bloom out and sets them back bare', () => {
    const state = produce(crowded(4, 8), (draft) => {
      for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 40);
    });
    const reset = resetHardscape(state);

    for (const kind of ALGAE_KINDS) {
      const lifted = placeShare(ALGAE[kind].habitat, 'hardscape', state);
      expect(kindTissue(reset, kind)).toBeCloseTo(kindTissue(state, kind) * (1 - lifted), 12);
    }
    expect(bloomsTissue(reset)).toBeLessThan(bloomsTissue(state));
  });

  it('keeps every piece of a tank carrying more than its slots', () => {
    const state = crowded(5, 2);
    expect(resetHardscape(state).equipment.hardscape.items).toHaveLength(5);
  });
});

describe('processEquipment', () => {
  it('fills the auto doser with the formula the config carries', () => {
    const tuned = produce(DEFAULT_CONFIG, (draft) => {
      draft.nutrients.fertilizerFormula.nitrate = 10;
    });
    const state = produce(createSimulation({ tankCapacity: 100 }), (draft) => {
      draft.tick = draft.equipment.autoDoser.startHour;
      draft.equipment.autoDoser.enabled = true;
      draft.equipment.autoDoser.doseAmountMl = 2;
    });

    const nitrate = processEquipment(state, tuned).effects.find(
      (effect) => effect.source === 'auto-doser' && effect.resource === 'nitrate'
    );
    expect(nitrate?.delta).toBe(20);
  });
});
