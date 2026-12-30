import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type SimulationConfig, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG } from '../config/index.js';
import { gasExchangeDefaults } from '../config/gas-exchange.js';
import { applyEffects } from '../core/effects.js';
import { CO2_MASS_RATE } from '../equipment/co2-generator.js';
import { tick } from '../tick.js';
import { exchangeRates, gasSaturation, halfHourExchange, type Gas } from './gas-exchange.js';

const GASES: Gas[] = ['oxygen', 'co2'];

const tank = (changes: Partial<SimulationState['resources']> = {}, config: Partial<SimulationConfig> = {}): SimulationState =>
  produce(createSimulation({ tankCapacity: 100, filter: { enabled: false }, ...config }), (draft) => {
    Object.assign(draft.resources, changes);
  });

const saturationIn = ({ resources }: SimulationState): Record<Gas, number> =>
  gasSaturation(resources.temperature, gasExchangeDefaults);

const rate = (changes: Partial<SimulationState['resources']>): number =>
  exchangeRates(tank(changes), gasExchangeDefaults).oxygen;

const halfHour = (state: SimulationState): SimulationState =>
  applyEffects(state, halfHourExchange(state, 'passive', DEFAULT_CONFIG));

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
    expect(rate({ airFlow: 60, water: 50 })).toBeCloseTo(2 * rate({ airFlow: 60, water: 100 }), 12);
  });

  it('moves CO₂ a little slower than oxygen, at one ratio whatever drives them', () => {
    const [still, stirred] = [{}, { flow: 600, airFlow: 120 }].map((changes) => {
      const rates = exchangeRates(tank(changes), gasExchangeDefaults);
      return rates.co2 / rates.oxygen;
    });
    expect(still).toBeLessThan(1);
    expect(still).toBeCloseTo(stirred!, 12);
  });
});

describe('halfHourExchange', () => {
  it('moves nothing at saturation', () => {
    const state = tank();
    expect(halfHourExchange(tank(saturationIn(state)), 'passive', DEFAULT_CONFIG)).toEqual([]);
  });

  it.each(GASES)('moves %s in below saturation and out above it, equally at equal gaps', (gas) => {
    const saturation = saturationIn(tank())[gas];
    const moved = (level: number): number => {
      const state = tank({ [gas]: level });
      return halfHour(state).resources[gas] - level;
    };
    expect(moved(saturation * 0.5)).toBeGreaterThan(0);
    expect(moved(saturation * 1.5)).toBeCloseTo(-moved(saturation * 0.5), 12);
  });

  it.each(GASES)('never carries %s across saturation, at any rate', (gas) => {
    for (const airFlow of [0, 100, 1e4, 1e8]) {
      for (const share of [0, 0.5, 2, 40]) {
        const saturation = saturationIn(tank())[gas];
        const after = halfHour(tank({ airFlow, flow: airFlow, [gas]: saturation * share })).resources[gas];
        expect(Math.abs(after - saturation)).toBeLessThanOrEqual(Math.abs(share - 1) * saturation + 1e-12);
        expect((after - saturation) * (share - 1)).toBeGreaterThanOrEqual(-1e-12);
      }
    }
  });

  it('leaves two half-hours where one exponential approach would', () => {
    const start = tank({ flow: 500, oxygen: 2 });
    const { oxygen: k } = exchangeRates(start, gasExchangeDefaults);
    const { oxygen: saturation } = saturationIn(start);
    expect(halfHour(halfHour(start)).resources.oxygen).toBeCloseTo(saturation + (2 - saturation) * Math.exp(-k), 12);
  });

  it('takes nothing out of a dry tank', () => {
    expect(halfHourExchange(tank({ water: 0, flow: 500, airFlow: 60 }), 'passive', DEFAULT_CONFIG)).toEqual([]);
  });
});

describe('a tank under the air', () => {
  it('sits at saturation however hard a nano is aerated', () => {
    const nano = createSimulation({ tankCapacity: 5, airPump: { enabled: true }, powerhead: { enabled: true, flowRateGPH: 850 } });
    expect(exchangeRates(nano, gasExchangeDefaults).oxygen).toBeGreaterThan(2);
    let state = produce(nano, (draft) => void Object.assign(draft.resources, { oxygen: 30, co2: 60 }));
    for (let hour = 0; hour < 48; hour++) {
      const before = state;
      state = tick(state);
      for (const gas of GASES) expect(state.resources[gas]).toBeLessThanOrEqual(before.resources[gas] + 1e-3);
    }
    const saturation = saturationIn(state);
    for (const gas of GASES) expect(state.resources[gas] / saturation[gas]).toBeCloseTo(1, 2);
  });

  const injected = (bubbleRate: number, extra: Partial<SimulationConfig> = {}): number => {
    const state = createSimulation({
      tankCapacity: 100,
      filter: { enabled: true, type: 'canister' },
      light: { enabled: false },
      co2Generator: { enabled: true, bubbleRate, schedule: { startHour: 0, duration: 24 } },
      ...extra,
    });
    return run(state, 72).resources.co2;
  };

  it('holds injected CO₂ where it escapes as fast as it goes in, in proportion to the injection, with no ceiling', () => {
    const [one, two, forty] = [1, 2, 40].map((rate) => injected(rate) - injected(0)) as [number, number, number];
    expect(two).toBeCloseTo(2 * one, 6);
    expect(forty).toBeCloseTo(40 * one, 4);
    expect(forty).toBeGreaterThan(100);
  });

  it('escapes at the plateau what the injector meters', () => {
    const state = createSimulation({ tankCapacity: 100, filter: { enabled: true, type: 'canister' }, light: { enabled: false } });
    const k = exchangeRates(state, gasExchangeDefaults).co2;
    const expected = CO2_MASS_RATE / 100 / k;
    expect((injected(1) - injected(0)) / expected).toBeCloseTo(1, 1);
  });

  it('loses injected CO₂ to an air stone', () => {
    expect(injected(2, { airPump: { enabled: true } })).toBeLessThan(0.8 * injected(2));
  });
});
