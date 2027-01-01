import { describe, it, expect } from 'vitest';
import { deltaOf } from '../tests/effects.js';
import { produce } from 'immer';
import {
  calciteDissolved,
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
  type HardscapeItem,
  type HardscapeType,
  type ScapeHour,
} from './hardscape.js';
import { calciteSaturation, freeCo2, getPh, totalCarbon } from '../core/carbonate.js';
import { MW_CACO3, MW_CO2 } from '../core/chemistry.js';
import { applyEffects } from '../core/effects.js';
import { LITERS_PER_GALLON } from '../core/units.js';
import { getDkh, getGhMass, getKhMass, getPpm, stockHeld } from '../resources/index.js';
import type { SimulationState } from '../state.js';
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
/** The water the hour leaves, its carbon all still in it. */
const after = (water: Water, { dissolved, acid }: ScapeHour): Water => {
  const kh = water.kh + dissolved - acid;
  const carbon = totalCarbon(water.co2, getDkh(water.kh, WATER)) + getPpm((dissolved * MW_CO2) / MW_CACO3, WATER);
  return { ...water, kh, gh: water.gh + dissolved, co2: freeCo2(carbon, getDkh(kh, WATER)) };
};
/** Months under air that holds the CO₂ where it stands. */
function left(water: Water, items: HardscapeItem[], hours: number): Water {
  let now = water;
  for (let hour = 0; hour < hours; hour++) now = { ...after(now, scapeHour(now, items)), co2: water.co2 };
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

  it('dissolves under saturation, rests at it and grows past it, faster the further past, with no jump between', () => {
    const at = (saturation: number, rocks = 1): number => calciteDissolved(rocks, WATER, 8, saturation);
    expect(at(0.5)).toBeGreaterThan(0);
    expect(at(1)).toBeCloseTo(0, 15);
    expect(at(1 + 1e-9)).toBeCloseTo(at(1 - 1e-9), 6);
    expect(at(2)).toBeLessThan(0);
    expect(at(4)).toBeLessThan(at(2));
    expect(at(11, 0) / at(6, 0)).toBeCloseTo(4, 10);
    expect(at(0.5, 0)).toBeCloseTo(0, 15);
  });

  it('dissolves at much one rate in any water a fish lives in, and faster in acid', () => {
    const at = (ph: number): number => calciteDissolved(1, WATER, ph, 0);
    expect(at(6) / at(9)).toBeLessThan(1.5);
    expect(at(4) / at(7)).toBeGreaterThan(10);
  });

  it('grows no slower as pH rises over the same KH and GH', () => {
    const grown = [1.2, 0.3, 0.05, 0.005].map((co2) => {
      const water = soft(8, 10, co2);
      return -calciteDissolved(1, 0, getPh(water), calciteSaturation(water));
    });
    expect(grown[0]).toBeGreaterThan(0);
    grown.slice(1).forEach((rate, i) => expect(rate).toBeGreaterThanOrEqual(grown[i]!));
  });

  it('comes out of water past saturation with no rock in it, the faster the higher its pH, never past Ω = 1 in an hour', () => {
    const [air, stripped, bare] = [1.2, 0.1, 0.001].map((co2) => soft(12, 14, co2)) as [Water, Water, Water];
    const rates = [air, stripped, bare].map((water) => -scapeHour(water, []).dissolved);
    expect(rates[0]).toBeGreaterThan(0);
    expect(rates[1]).toBeGreaterThan(rates[0]!);
    expect(rates[2]).toBeGreaterThan(rates[1]!);

    const end = after(bare, scapeHour(bare, pieces('calcite_rock', 1e5)));
    expect(calciteSaturation(end)).toBeGreaterThanOrEqual(1);
    expect(calciteSaturation(end)).toBeLessThan(2);
    expect(getPh(end)).toBeLessThan(getPh(bare));
  });

  it('leaves water short of saturation alone where there is no rock', () => {
    expect(scapeHour(soft(4, 4, 20), []).dissolved).toBeCloseTo(0, 15);
  });
});

describe('tannic acid', () => {
  const wood = pieces('driftwood', 2);

  it('gives up half its protons at its pKa and less in more acid water', () => {
    expect(tanninDissociation(TANNIN_PKA)).toBeCloseTo(0.5, 10);
    expect(tanninDissociation(TANNIN_PKA - 1)).toBeLessThan(0.1);
    expect(tanninDissociation(TANNIN_PKA + 3)).toBeGreaterThan(0.99);
  });

  it('leaches in proportion to the tannins left', () => {
    const spent = wood.map((item) => ({ ...item, tannins: item.tannins / 4 }));
    expect(scapeHour(soft(4), spent).acid).toBeCloseTo(scapeHour(soft(4), wood).acid / 4, 3);
  });

  it('acidifies unbuffered water as a weak acid does, by the square root of the acid added', () => {
    const [ph, quadrupled] = [2, 8].map((count) => getPh(left(soft(0), pieces('driftwood', count), 24 * 120)));
    expect(ph).toBeGreaterThan(TANNIN_PKA - 1);
    expect(ph! - quadrupled!).toBeGreaterThan(0.2);
    expect(ph! - quadrupled!).toBeLessThan(0.4);
  });

  it('cannot overshoot in an hour, however much wood', () => {
    const { acid } = scapeHour(soft(0), pieces('driftwood', 1000));
    expect(getPh(after(soft(0), { dissolved: 0, acid }))).toBeGreaterThan(3);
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
    const next = applyEffects(state, hardscapeUpdate(state));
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
