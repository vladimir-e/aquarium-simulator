import { describe, it, expect } from 'vitest';
import { after, left, waterOf } from '../tests/calcite.js';
import { deltaOf, movedBy } from '../tests/effects.js';
import { produce } from 'immer';
import {
  calculateHardscapeSlots,
  calculateHardscapeTotalSurface,
  scapeHour,
  tanninDissociation,
  checkHardscapeCapacity,
  createHardscapeItem,
  hardscapeUpdate,
  HARDSCAPE_SURFACE,
  TANNIN_LEACH_RATE,
  TANNIN_PKA,
} from './hardscape.js';
import type { HardscapeItem, HardscapeType } from '../tank/fittings.js';
import { calciteSaturation, getPh } from '../base/carbonate.js';
import { LITERS_PER_GALLON } from '../base/units.js';
import { stockHeld } from '../tank/resources/index.js';
import type { SimulationState } from '../tank/state.js';
import { createSimulation } from '../create-simulation.js';
import { calculateSurface } from './surface.js';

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

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])('gives a tank of %s half-gallons a slot each up to the cap, its litres exact or rounded', (halves) => {
    const liters = (halves / 2) * LITERS_PER_GALLON;
    expect([liters, Number(liters.toFixed(2))].map(calculateHardscapeSlots)).toEqual([Math.min(8, halves), Math.min(8, halves)]);
  });

  it.each([[7.57, 4], [9.46, 5], [15.14, 8]])('gives %s L %s slots', (liters, slots) => {
    expect(calculateHardscapeSlots(liters)).toBe(slots);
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
    expect(calculateSurface(withHardscape)).toBe(
      calculateSurface(createSimulation(bare)) + calculateHardscapeTotalSurface(items)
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

const pieces = (type: HardscapeType, count = 1): HardscapeItem[] =>
  Array.from({ length: count }, (_, i) => createHardscapeItem(`${type}-${i}`, type));

describe('tannic acid', () => {
  const wood = pieces('driftwood', 2);

  it('gives up half its protons at its pKa and less in more acid water', () => {
    expect(tanninDissociation(TANNIN_PKA)).toBeCloseTo(0.5, 10);
    expect(tanninDissociation(TANNIN_PKA - 1)).toBeLessThan(0.1);
    expect(tanninDissociation(TANNIN_PKA + 3)).toBeGreaterThan(0.99);
  });

  it('leaches in proportion to the tannins left', () => {
    const spent = wood.map((item) => ({ ...item, tannins: item.tannins / 4 }));
    expect(scapeHour(waterOf(4), spent).acid).toBeCloseTo(scapeHour(waterOf(4), wood).acid / 4, 3);
  });

  it('acidifies unbuffered water as a weak acid does, by the square root of the acid added', () => {
    const [ph, quadrupled] = [2, 8].map((count) => getPh(left(waterOf(0), (water) => scapeHour(water, pieces('driftwood', count)), 24 * 120)));
    expect(ph).toBeGreaterThan(TANNIN_PKA - 1);
    expect(ph! - quadrupled!).toBeGreaterThan(0.2);
    expect(ph! - quadrupled!).toBeLessThan(0.4);
  });

  it('cannot overshoot in an hour, however much wood', () => {
    const { acid } = scapeHour(waterOf(0), pieces('driftwood', 1000));
    expect(getPh(after(waterOf(0), { dissolved: 0, acid }))).toBeGreaterThan(3);
  });
});

describe('rock and wood in the same water', () => {
  const wood = pieces('driftwood', 2);
  const scape = [...pieces('calcite_rock'), ...wood];
  const tannins = wood.reduce((total, item) => total + item.tannins, 0);

  it.each([
    ['soft', waterOf(1)],
    ['hard', waterOf(8, 8, 30)],
    ['acid', waterOf(-1, 3)],
  ])('ends the hour in %s water at the pH its acid was read at, the rock freeing more of it', (_, water) => {
    const hour = scapeHour(water, scape);
    const end = after(water, hour);

    expect(hour.dissolved).toBeGreaterThan(0);
    expect(hour.acid / tannins).toBeCloseTo(
      TANNIN_LEACH_RATE * tanninDissociation(getPh(end)),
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
      .filter((effect) => effect.resource === 'kh')
      .reduce((sum, effect) => sum + deltaOf(effect), 0);

  it('leaves KH alone in an inert scape', () => {
    expect(khDelta(tank(['neutral_rock', 'plastic_decoration']))).toBe(0);
  });

  it('adds KH for calcite and spends it for driftwood', () => {
    expect(khDelta(tank(['calcite_rock']))).toBeGreaterThan(0);
    expect(khDelta(tank(['driftwood']))).toBeLessThan(0);
  });

  it('dissolves calcite as one flow that adds KH and GH in equal measure', () => {
    const effects = hardscapeUpdate(tank(['calcite_rock', 'calcite_rock']));
    const kh = effects.filter((effect) => effect.resource === 'kh');
    const gh = effects.filter((effect) => effect.resource === 'gh');

    expect(kh).toHaveLength(1);
    expect(gh).toHaveLength(1);
    expect(kh[0].delta).toBeGreaterThan(0);
    expect(gh[0].delta).toBe(kh[0].delta);
  });

  it('leaves GH alone for driftwood: tannic acid spends carbonate, not calcium', () => {
    expect(hardscapeUpdate(tank(['driftwood'])).some((e) => e.resource === 'gh')).toBe(false);
  });

  it('draws the acid it spends out of the wood, every piece giving the same share of what it has left', () => {
    const state = produce(tank(['driftwood', 'neutral_rock', 'driftwood']), (draft) => {
      draft.equipment.hardscape.items[0]!.tannins /= 3;
    });
    const next = movedBy(state, hardscapeUpdate(state));
    expect(stockHeld(state, 'tannins') - stockHeld(next, 'tannins')).toBeCloseTo(-khDelta(state), 10);

    const [worn, rock, fresh] = next.equipment.hardscape.items.map(({ tannins }) => tannins);
    expect(rock).toBe(0);
    expect(worn! / fresh!).toBeCloseTo(1 / 3, 12);
  });

  it('does nothing in a drained tank', () => {
    const drained = produce(tank(['calcite_rock', 'driftwood']), (draft) => {
      draft.resources.water = 0;
    });
    expect(hardscapeUpdate(drained)).toEqual([]);
  });
});
