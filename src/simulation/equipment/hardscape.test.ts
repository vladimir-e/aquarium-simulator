import { calciteSaturation } from '../core/carbonate.js';
import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { produce } from 'immer';
import {
  calculateHardscapeTotalSurface,
  scapeHour,
  tanninDissociation,
  checkHardscapeCapacity,
  createHardscapeItem,
  hardscapeUpdate,
  HARDSCAPE_SURFACE,
  HARDSCAPE_TANNINS,
  type HardscapeItem,
  type HardscapeType,
  type ScapeHour,
} from './hardscape.js';
import { waterChemistryDefaults } from '../config/water-chemistry.js';
import { getPh } from '../core/carbonate.js';
import { getGhMass, getKhMass } from '../resources/helpers.js';
import { calculateHardscapeSlots, createSimulation, type SimulationState } from '../state.js';

describe('calculateHardscapeTotalSurface', () => {
  it('sums each item’s surface', () => {
    const items: HardscapeItem[] = [
      createHardscapeItem('1', 'neutral_rock'),
      createHardscapeItem('2', 'driftwood'),
      createHardscapeItem('3', 'driftwood'),
    ];
    expect(calculateHardscapeTotalSurface([])).toBe(0);
    expect(calculateHardscapeTotalSurface(items)).toBe(
      HARDSCAPE_SURFACE.neutral_rock + 2 * HARDSCAPE_SURFACE.driftwood
    );
  });
});

describe('calculateHardscapeSlots', () => {
  it('grows with the tank and stops at a cap', () => {
    const slots = [1, 3, 5, 10, 20, 40, 100, 1000].map(calculateHardscapeSlots);
    for (let i = 1; i < slots.length; i++) expect(slots[i]).toBeGreaterThanOrEqual(slots[i - 1]!);
    expect(slots[0]).toBe(0);
    expect(calculateHardscapeSlots(100)).toBe(calculateHardscapeSlots(1000));
  });
});

describe('checkHardscapeCapacity', () => {
  const items = (n: number): HardscapeItem[] =>
    Array.from({ length: n }, (_, i) => createHardscapeItem(`rock_${i}`, 'neutral_rock'));

  it('says nothing while a slot is free', () => {
    expect(checkHardscapeCapacity(items(4), 5)).toEqual({ ok: true, message: '' });
  });

  it('refuses with the ceiling it was measured against', () => {
    expect(checkHardscapeCapacity(items(5), 5)).toEqual({
      ok: false,
      message: 'Tank at hardscape capacity (5 slots max)',
    });
  });
});

describe('createSimulation with hardscape', () => {
  it('starts empty, with the slots the tank size allows', () => {
    const state = createSimulation({ tankCapacity: 10 });
    expect(state.equipment.hardscape.items).toEqual([]);
    expect(state.tank.hardscapeSlots).toBe(calculateHardscapeSlots(10));
  });

  it('counts the items it starts with into the colonisable surface', () => {
    const items: HardscapeItem[] = [
      createHardscapeItem('test-1', 'driftwood'),
      createHardscapeItem('test-2', 'neutral_rock'),
    ];
    const bare = { tankCapacity: 75, filter: { enabled: false }, substrate: { type: 'none' as const } };
    const withHardscape = createSimulation({ ...bare, hardscape: { items } });

    expect(withHardscape.equipment.hardscape.items).toEqual(items);
    expect(withHardscape.resources.surface).toBe(
      createSimulation(bare).resources.surface + calculateHardscapeTotalSurface(items)
    );
  });
});

describe('createHardscapeItem', () => {
  it('gives only driftwood tannins to leach', () => {
    expect(createHardscapeItem('w', 'driftwood').tannins).toBeGreaterThan(0);
    for (const type of ['neutral_rock', 'calcite_rock', 'plastic_decoration'] as const) {
      expect(createHardscapeItem('x', type).tannins).toBe(0);
    }
  });
});

const WATER = 100;
const soft = (dkh: number, dgh = Math.max(0, dkh), co2 = 4): Parameters<typeof scapeHour>[0] => ({
  co2,
  kh: getKhMass(dkh, WATER),
  gh: getGhMass(dgh, WATER),
  water: WATER,
});
const pieces = (type: HardscapeType, count = 1): HardscapeItem[] =>
  Array.from({ length: count }, (_, i) => createHardscapeItem(`${type}-${i}`, type));
type Water = ReturnType<typeof soft>;
const after = (water: Water, { dissolved, acid }: ScapeHour): Water => ({
  ...water,
  kh: water.kh + dissolved - acid,
  gh: water.gh + dissolved,
});
function left(water: Water, items: HardscapeItem[], hours: number): Water {
  let now = water;
  for (let hour = 0; hour < hours; hour++) now = after(now, scapeHour(now, items));
  return now;
}

describe('calcite', () => {
  const rock = pieces('calcite_rock');

  it('dissolves faster the more acid the water', () => {
    const [mild, sour] = [5, 20].map((co2) => scapeHour(soft(4, 4, co2), rock).dissolved);
    expect(sour).toBeGreaterThan(mild!);
    expect(scapeHour(soft(0), rock).dissolved).toBeGreaterThan(sour!);
  });

  it('never lifts water past saturation, in an hour or in months, however acid or however many the rocks', () => {
    for (const start of [soft(4), soft(0), soft(-2, 3), soft(-2, 0, 30)]) {
      for (const count of [1, 20]) {
        const scape = pieces('calcite_rock', count);
        for (const hours of [1, 24 * 90]) {
          expect(calciteSaturation(left(start, scape, hours))).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });

  it('comes to rest saturated, at more hardness where CO₂ holds the water acid', () => {
    const [air, injected] = [4, 30].map((co2) => left(soft(1, 1, co2), rock, 24 * 365));
    expect(calciteSaturation(air!)).toBeCloseTo(1, 3);
    expect(calciteSaturation(injected!)).toBeCloseTo(1, 3);
    expect(injected!.kh).toBeGreaterThan(air!.kh);
  });

  it('dissolves nothing into water already past saturation', () => {
    const hard = soft(15);
    expect(calciteSaturation(hard)).toBeGreaterThan(1);
    expect(scapeHour(hard, rock).dissolved).toBe(0);
  });
});

describe('tannic acid', () => {
  const wood = pieces('driftwood', 2);

  it('gives up half its protons at its pKa and less in more acid water', () => {
    const { tanninPka } = waterChemistryDefaults;
    expect(tanninDissociation(tanninPka)).toBeCloseTo(0.5, 10);
    expect(tanninDissociation(tanninPka - 1)).toBeLessThan(0.1);
    expect(tanninDissociation(tanninPka + 3)).toBeGreaterThan(0.99);
  });

  it('leaches in proportion to the tannins left', () => {
    const spent = wood.map((item) => ({ ...item, tannins: item.tannins / 4 }));
    expect(scapeHour(soft(4), spent).acid).toBeCloseTo(scapeHour(soft(4), wood).acid / 4, 3);
  });

  it('acidifies unbuffered water as a weak acid does, by the square root of the acid added', () => {
    const { tanninPka } = waterChemistryDefaults;
    const [ph, quadrupled] = [2, 8].map((count) => getPh(left(soft(0), pieces('driftwood', count), 24 * 120)));
    expect(ph).toBeGreaterThan(tanninPka - 1);
    expect(ph! - quadrupled!).toBeGreaterThan(0.2);
    expect(ph! - quadrupled!).toBeLessThan(0.4);
  });

  it('cannot overshoot in an hour, however much wood', () => {
    const { acid } = scapeHour(soft(0), pieces('driftwood', 1000));
    expect(getPh(after(soft(0), { dissolved: 0, acid, leached: 0 }))).toBeGreaterThan(3);
  });
});

describe('rock and wood in the same water', () => {
  const wood = pieces('driftwood', 2);
  const scape = [...pieces('calcite_rock'), ...wood];
  const tannins = wood.reduce((total, item) => total + item.tannins, 0);

  it.each([
    ['soft', soft(1)],
    ['hard', soft(8, 8, 30)],
    ['acid', soft(-1, 3)],
  ])('ends the hour in %s water at the pH its acid was read at, the rock freeing more of it', (_, water) => {
    const hour = scapeHour(water, scape);
    const end = after(water, hour);

    expect(hour.dissolved).toBeGreaterThan(0);
    expect(hour.acid / tannins).toBeCloseTo(
      waterChemistryDefaults.tanninLeachRate * tanninDissociation(getPh(end)),
      10
    );
    expect(hour.acid).toBeGreaterThanOrEqual(scapeHour(water, wood).acid);
    expect(calciteSaturation(end)).toBeLessThanOrEqual(1 + 1e-9);
  });
});

describe('hardscapeUpdate', () => {
  const tank = (hardscape: HardscapeType[]): SimulationState =>
    produce(
      createSimulation({
        tankCapacity: 100,
        tapKh: 2,
        hardscape: { items: hardscape.map((type, i) => ({ id: String(i), type })) },
      }),
      (draft) => void (draft.resources.co2 = 4)
    );

  const khDelta = (state: SimulationState): number =>
    hardscapeUpdate(state)
      .effects.filter((effect) => effect.resource === 'kh')
      .reduce((sum, effect) => sum + deltaOf(effect), 0);

  it('leaves KH alone in an inert scape', () => {
    expect(khDelta(tank(['neutral_rock', 'plastic_decoration']))).toBe(0);
  });

  it('adds KH for calcite and spends it for driftwood', () => {
    expect(khDelta(tank(['calcite_rock']))).toBeGreaterThan(0);
    expect(khDelta(tank(['driftwood']))).toBeLessThan(0);
  });

  it('dissolves calcite as one flow that adds KH and GH in equal measure', () => {
    const { effects } = hardscapeUpdate(tank(['calcite_rock', 'calcite_rock']));
    const kh = effects.filter((effect) => effect.resource === 'kh');
    const gh = effects.filter((effect) => effect.resource === 'gh');

    expect(kh).toHaveLength(1);
    expect(gh).toHaveLength(1);
    expect(kh[0].delta).toBeGreaterThan(0);
    expect(gh[0].delta).toBe(kh[0].delta);
  });

  it('leaves GH alone for driftwood: tannic acid spends carbonate, not calcium', () => {
    expect(hardscapeUpdate(tank(['driftwood'])).effects.some((e) => e.resource === 'gh')).toBe(false);
  });

  it('draws the acid it spends out of the piece', () => {
    const state = tank(['driftwood']);
    const next = hardscapeUpdate(state).state;
    const spent = HARDSCAPE_TANNINS.driftwood - next.equipment.hardscape.items[0]!.tannins;
    expect(spent).toBeCloseTo(-khDelta(state), 10);
  });

  it('does nothing in a drained tank', () => {
    const drained = produce(tank(['calcite_rock', 'driftwood']), (draft) => {
      draft.resources.water = 0;
    });
    expect(hardscapeUpdate(drained).effects).toEqual([]);
  });
});
