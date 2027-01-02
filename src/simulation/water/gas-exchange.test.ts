import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type SimulationConfig } from '../create-simulation.js';
import type { SimulationState } from '../tank/state.js';
import { boundCarbon, CO2_PER_DEGREE, getPh } from '../base/carbonate.js';
import { filmVelocity } from '../base/film.js';
import { co2Enhancement, co2PerLitreOfAir, GASES, type Gas } from '../base/gases.js';
import { getDkh, getKhMass } from '../base/concentration.js';
import { freeCarbon } from '../tests/carbon.js';
import { CO2_MASS_RATE } from '../equipment/co2-generator.js';
import { tick } from '../hour/tick.js';
import {
  carbonLeft,
  type CarbonHour,
  CO2_VELOCITY_RATIO,
  exchangeRates,
  gasHour,
  gasHours,
  gasSaturation,
  hourEnd,
  surfaceExchange,
  SURFACE_FILM,
} from './gas-exchange.js';
import type { GasHour } from '../tank/system.js';
import { tankConditions } from '../hour/conditions.js';
import type { Conditions } from '../tank/conditions.js';
import { movedBy } from '../tests/effects.js';

const tank = (changes: Partial<SimulationState['resources']> = {}, config: Partial<SimulationConfig> = {}): SimulationState =>
  produce(createSimulation({ tankCapacity: 100, filter: { enabled: false }, ...config }), (draft) => {
    Object.assign(draft.resources, changes);
  });

const saturationIn = ({ resources, environment }: SimulationState): Record<Gas, number> =>
  gasSaturation(resources.temperature, environment.roomCo2);

type Moving = Pick<Conditions, 'flow' | 'airFlow'>;
const STILL: Moving = { flow: 0, airFlow: 0 };

const rate = (moving: Partial<Moving>, water = 100): number =>
  exchangeRates(tank({ water }), { ...STILL, ...moving }).oxygen;

function run(state: SimulationState, hours: number): SimulationState {
  let ran = state;
  for (let hour = 0; hour < hours; hour++) ran = tick(ran);
  return ran;
}

describe('exchangeRates', () => {
  it('rises with flow at every turnover, by less for each doubling’s worth of water moved', () => {
    const turnovers = [0, 0.1, 0.5, 1, 5, 10, 50, 100];
    const rates = turnovers.map((turnover) => rate({ flow: turnover * 100 }));
    expect(rates[0]).toBeGreaterThan(0);
    const slopes = rates.slice(1).map((r, i) => (r - rates[i]!) / (turnovers[i + 1]! - turnovers[i]!));
    slopes.forEach((slope, i) => {
      expect(slope).toBeGreaterThan(0);
      if (i > 0) expect(slope).toBeLessThan(slopes[i - 1]!);
    });
  });

  it('rises with every litre of air alike, over water of any flow', () => {
    for (const flow of [0, 400]) {
      const [none, one, two] = [0, 60, 120].map((airFlow) => rate({ flow, airFlow })) as [number, number, number];
      expect(one).toBeGreaterThan(none);
      expect(two - one).toBeCloseTo(one - none, 12);
    }
  });

  it('spreads the same air thinner over more water', () => {
    expect(rate({ airFlow: 60 }, 50)).toBeCloseTo(2 * rate({ airFlow: 60 }, 100), 12);
  });

  it('moves CO₂ across the surface as its diffusion and its reactions in the film carry it, and slower in bubbles, which fill with it', () => {
    const ratio = (changes: Partial<Moving>): number => {
      const state = tank();
      const moving = { ...STILL, ...changes };
      const rates = exchangeRates(state, moving);
      const velocity = CO2_VELOCITY_RATIO * filmVelocity(moving.flow / state.tank.capacity, SURFACE_FILM);
      return rates.co2 / rates.oxygen / co2Enhancement(getPh(state.resources), velocity);
    };
    expect(ratio({})).toBeCloseTo(CO2_VELOCITY_RATIO, 12);
    expect(ratio({ flow: 600 })).toBeCloseTo(CO2_VELOCITY_RATIO, 12);
    expect(ratio({ airFlow: 120 })).toBeLessThan(ratio({}));
  });

  it('never carries out more CO₂ than the air it bubbles holds in balance', () => {
    const exchanged = (airFlow: number, litres: number): number => {
      const state = createSimulation({ tankCapacity: litres, filter: { enabled: false } });
      return exchangeRates(state, { ...STILL, airFlow }).co2 * state.resources.water;
    };
    const most = co2PerLitreOfAir(tank().resources.temperature);
    for (const airFlow of [1, 60, 6000]) expect((exchanged(airFlow, 100) - exchanged(0, 100)) / airFlow).toBeLessThan(most);
  });
});

describe('an hour under the air', () => {
  const RATES = [0, 1e-307, 1e-6, 0.3, 2, 40, 1e4];
  const SATURATION = 8;
  const hourAt = (rate: number, level: number): GasHour => gasHour(rate, level, SATURATION);

  it('levels off at saturation plus the source over the rate, at any rate', () => {
    for (const rate of [1e-3, 0.3, 2, 40]) {
      const plateau = SATURATION + 5 / rate;
      expect(hourEnd(hourAt(rate, plateau), 5) / plateau).toBeCloseTo(1, 12);
      expect(hourEnd(hourAt(rate, 3), 5)).toBeLessThanOrEqual(plateau);
    }
  });

  it('adds the whole source where no air reaches the water', () => {
    for (const rate of [0, 1e-307]) expect(hourEnd(hourAt(rate, 3), 5)).toBe(8);
    expect(hourEnd(hourAt(1e-6, 3), 5)).toBeCloseTo(8, 4);
  });

  it('never passes the level its source holds it at', () => {
    for (const rate of RATES.slice(2)) {
      for (const source of [-1, 0, 7]) {
        const plateau = SATURATION + source / rate;
        for (const level of [0, 4, 30, 500]) {
          expect((hourEnd(hourAt(rate, level), source) - plateau) * (level - plateau)).toBeGreaterThanOrEqual(-1e-6);
        }
      }
    }
  });

  it('runs two half-hours as one', () => {
    for (const rate of RATES) {
      const middle = hourEnd(hourAt(rate / 2, 3), 1);
      expect(hourEnd(hourAt(rate / 2, middle), 1)).toBeCloseTo(hourEnd(hourAt(rate, 3), 2), 9);
    }
  });
});

describe('surfaceExchange', () => {
  const crossed = (state: SimulationState, source: Record<Gas, number>, moving: Partial<Moving> = {}): SimulationState =>
    movedBy(state, surfaceExchange(state.resources, gasHours(state, { ...tankConditions(state), ...moving }), source));

  it('moves nothing at saturation, and nothing in a dry tank', () => {
    const still = { oxygen: 0, co2: 0 };
    const held = tank(saturationIn(tank()));
    const dry = tank({ water: 0 });
    for (const gas of GASES) expect(crossed(held, still).resources[gas]).toBeCloseTo(held.resources[gas], 10);
    expect(crossed(dry, still, { flow: 500, airFlow: 60 })).toBe(dry);
  });

  it('carries out of each gas what its source put in past what stays', () => {
    const state = tank();
    const moving = { flow: 500 };
    const source = { oxygen: 3, co2: 3 };
    const { oxygen, co2 } = crossed(state, source, moving).resources;
    const hours = gasHours(state, { ...tankConditions(state), ...moving });
    expect(oxygen + 3).toBeCloseTo(hourEnd(hours.oxygen, 3), 12);
    expect(co2 + 3).toBeCloseTo(carbonLeft({ ...hours.co2, source: 3 }), 10);
  });

  it('turns the bicarbonate acid spends into CO₂, and loses no carbon doing it', () => {
    const state = tank({ co2: 2 });
    const { kh, water, co2 } = state.resources;
    const spent = produce(state, (draft) => void (draft.resources.kh -= getKhMass(1, water)));
    const none = { oxygen: 0, co2: 0 };
    const open = gasHours(state, tankConditions(state));
    const sealed = { oxygen: { untouched: state.resources.oxygen, kept: 1 }, co2: { ...open.co2, rate: 0 } };
    const after = movedBy(spent, surfaceExchange(spent.resources, sealed, none)).resources;
    expect(after.co2 - co2).toBeGreaterThan(0.9 * CO2_PER_DEGREE);
    expect(after.co2 + boundCarbon(after.co2, getDkh(after.kh, water))).toBeCloseTo(co2 + boundCarbon(co2, getDkh(kh, water)), 9);
  });
});

describe('an hour of CO₂', () => {
  const hour = (more: Partial<CarbonHour> = {}): CarbonHour => ({ rate: 0.3, level: 1, saturation: 1.2, dkh: 5, source: 0, ...more });

  it('runs as any gas’s where the water binds none of it', () => {
    for (const rate of [0, 0.3, 40]) {
      for (const source of [-0.5, 0, 7]) {
        expect(carbonLeft(freeCarbon(3, { rate, saturation: 1.2, source }))).toBeCloseTo(hourEnd(gasHour(rate, 3, 1.2), source), 6);
      }
    }
  });

  it('closes on saturation plus the source over the rate, slower the more of it the KH binds, and never passes it', () => {
    const plateau = 1.2 - 0.3 / 0.3;
    const ends = [0, 5, 20].map((dkh) => carbonLeft(hour({ dkh, source: -0.3 })));
    ends.slice(1).forEach((end, i) => expect(end).toBeGreaterThan(ends[i]!));
    for (const end of ends) expect(end).toBeGreaterThan(plateau);
    expect(carbonLeft(hour({ level: plateau, source: -0.3 }))).toBeCloseTo(plateau, 9);
    for (const source of [-0.3, 0, 7]) {
      expect(carbonLeft(hour({ rate: 1e4, source }))).toBeCloseTo(1.2 + source / 1e4, 6);
    }
  });

  it('keeps every mg where no air reaches it', () => {
    for (const source of [-20, -1, 0, 5]) {
      const end = carbonLeft(hour({ rate: 0, source }));
      expect(end + boundCarbon(end, 5)).toBeCloseTo(1 + boundCarbon(1, 5) + source, 8);
    }
  });
});

describe('a tank under the air', () => {
  it('sits at saturation however hard a nano is aerated', () => {
    const nano = createSimulation({ tankCapacity: 5, airPump: { enabled: true }, powerhead: { enabled: true, flowRateGPH: 850 } });
    expect(exchangeRates(nano, tankConditions(nano)).oxygen).toBeGreaterThan(2);
    let state = produce(nano, (draft) => void Object.assign(draft.resources, { oxygen: 30, co2: 60 }));
    for (let hour = 0; hour < 48; hour++) {
      const before = state;
      state = tick(state);
      for (const gas of GASES) expect(state.resources[gas]).toBeLessThanOrEqual(before.resources[gas] + 1e-3);
    }
    const saturation = saturationIn(state);
    for (const gas of GASES) expect(state.resources[gas] / saturation[gas]).toBeCloseTo(1, 2);
  });

  it('fills, and settles with nothing living in it, at the CO₂ of its own room', () => {
    for (const roomCo2 of [420, 1600]) {
      const filled = createSimulation({ tankCapacity: 100, roomCo2, initialTemperature: 22 });
      expect(filled.resources.co2).toBeCloseTo(gasSaturation(22, roomCo2).co2, 12);
      const flat = produce(filled, (draft) => void (draft.resources.co2 = 0));
      const settled = run(flat, 24 * 14);
      expect(settled.resources.co2 / saturationIn(settled).co2).toBeCloseTo(1, 1);
    }
  });

  const BRISK: SimulationConfig = {
    tankCapacity: 100,
    filter: { enabled: true, type: 'canister' },
    powerhead: { enabled: true, flowRateGPH: 850 },
    light: { enabled: false },
  };
  const injected = (bubbleRate: number, extra: Partial<SimulationConfig> = {}): number => {
    const state = produce(createSimulation({ ...BRISK, ...extra }), (draft) => {
      Object.assign(draft.equipment.co2Generator, { enabled: true, bubbleRate, schedule: { startHour: 0, duration: 24 } });
    });
    return run(state, 72).resources.co2;
  };

  it('holds injected CO₂ where it escapes as fast as it goes in, in proportion to the injection, with no ceiling even far past what the dial takes', () => {
    const [one, two, forty] = [1, 2, 40].map((rate) => injected(rate) - injected(0)) as [number, number, number];
    expect(two / (2 * one)).toBeCloseTo(1, 2);
    expect(forty / (40 * one)).toBeCloseTo(1, 2);
    expect(forty).toBeGreaterThan(100);
  });

  it('escapes at the plateau what the injector meters', () => {
    const state = createSimulation(BRISK);
    const k = exchangeRates(state, tankConditions(state)).co2;
    const expected = CO2_MASS_RATE / 100 / k;
    expect((injected(1) - injected(0)) / expected).toBeCloseTo(1, 2);
  });

  it('loses injected CO₂ to an air stone', () => {
    expect(injected(2, { airPump: { enabled: true } })).toBeLessThan(0.8 * injected(2));
  });
});
