import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import type { Effect } from '../core/effects.js';
import { hourlyExchange } from '../core/kinetics.js';
import { createSimulation, type SimulationConfig, type SimulationState } from '../state.js';
import { tick } from '../tick.js';
import { DEFAULT_CONFIG, withTunable } from '../config/index.js';
import { gasExchangeDefaults } from '../config/gas-exchange.js';
import { NO_ORGANICS } from '../core/organics.js';
import { calculateCo2Injection } from '../equipment/co2-generator.js';
import {
  GASES,
  calculateO2Saturation,
  calculateCo2Equilibrium,
  gasEquilibrium,
  gasSolubility,
  waterViscosity,
  schmidtNumber,
  exchangeSurface,
  surfaceDissipation,
  surfaceK600,
  pistonVelocity,
  bubbleTransferUnits,
  exchangeRate,
  gasRelaxation,
  exchangeGases,
  type ExchangeSurface,
  type Gas,
} from './gas-exchange.js';

const config = gasExchangeDefaults;
const TEMPERATURES = [5, 15, 20, 25, 30, 40];

/** A lit-by-nothing, unstocked tank at the room's temperature: only the air moves its gases. */
function bare(options: Partial<SimulationConfig> = {}, capacity = 150): SimulationState {
  return produce(
    createSimulation({
      tankCapacity: capacity,
      initialTemperature: 25,
      roomTemperature: 25,
      heater: { enabled: false },
      light: { enabled: false },
      ...options,
    }),
    (draft) => {
      draft.resources.food = NO_ORGANICS;
      draft.resources.waste = NO_ORGANICS;
    }
  );
}

const still = { filter: { enabled: false } } as const;
const canister = { filter: { enabled: true, type: 'canister' } } as const;
const aerated = { ...canister, airPump: { enabled: true } } as const;

const SURFACE: ExchangeSurface = { area: 3500, water: 150, depth: 42, flow: 1200, air: 0, lid: 1, temperature: 25 };

const rateOf = (gas: Gas, state: SimulationState): number => exchangeRate(gas, exchangeSurface(state), config);

describe('calculateO2Saturation', () => {
  it('returns base saturation at the reference temperature', () => {
    expect(calculateO2Saturation(config.o2ReferenceTemp)).toBeCloseTo(config.o2SaturationBase, 2);
  });

  it('returns lower saturation at higher temperatures', () => {
    expect(calculateO2Saturation(25)).toBeLessThan(calculateO2Saturation(15));
    expect(calculateO2Saturation(35)).toBeLessThan(calculateO2Saturation(25));
  });

  it('has minimum of 4 mg/L even at extreme temperatures', () => {
    expect(calculateO2Saturation(100)).toBeGreaterThanOrEqual(4.0);
  });

  it('follows linear relationship with temperature', () => {
    expect(calculateO2Saturation(20) - calculateO2Saturation(30)).toBeCloseTo(10 * Math.abs(config.o2SaturationSlope), 2);
  });
});

describe('calculateCo2Equilibrium', () => {
  it('follows the room’s partial pressure: twice the CO2 in the air, twice in the water', () => {
    const doubled = { ...config, roomCo2: 2 * config.roomCo2 };
    for (const temperature of TEMPERATURES) {
      expect(calculateCo2Equilibrium(temperature, doubled)).toBeCloseTo(2 * calculateCo2Equilibrium(temperature, config), 12);
    }
  });

  it('holds more in colder water', () => {
    for (let i = 1; i < TEMPERATURES.length; i++) {
      expect(calculateCo2Equilibrium(TEMPERATURES[i]!)).toBeLessThan(calculateCo2Equilibrium(TEMPERATURES[i - 1]!));
    }
  });

  it('leaves water under outdoor air well under a milligram a litre', () => {
    const outdoors = calculateCo2Equilibrium(25, { ...config, roomCo2: 420 });
    expect(outdoors).toBeGreaterThan(0.4);
    expect(outdoors).toBeLessThan(0.8);
  });
});

describe('gasSolubility', () => {
  it('makes CO2 far more soluble than oxygen, and neither moves with how much of it the air holds', () => {
    const richer = { ...config, roomCo2: 3 * config.roomCo2 };
    for (const temperature of TEMPERATURES) {
      expect(gasSolubility('co2', temperature) / gasSolubility('oxygen', temperature)).toBeGreaterThan(15);
      expect(gasSolubility('co2', temperature, richer)).toBeCloseTo(gasSolubility('co2', temperature), 12);
    }
  });
});

describe('schmidtNumber', () => {
  it('falls as the water warms and thins', () => {
    for (const gas of GASES) {
      for (let i = 1; i < TEMPERATURES.length; i++) {
        expect(schmidtNumber(gas, TEMPERATURES[i]!)).toBeLessThan(schmidtNumber(gas, TEMPERATURES[i - 1]!));
        expect(waterViscosity(TEMPERATURES[i]!)).toBeLessThan(waterViscosity(TEMPERATURES[i - 1]!));
      }
    }
  });

  it('keeps two gases at the ratio of their diffusivities, whatever the temperature', () => {
    const ratio = schmidtNumber('co2', 20) / schmidtNumber('oxygen', 20);
    for (const temperature of TEMPERATURES) {
      expect(schmidtNumber('co2', temperature) / schmidtNumber('oxygen', temperature)).toBeCloseTo(ratio, 12);
    }
  });
});

describe('pistonVelocity', () => {
  it('is the quoted velocity for a gas whose Schmidt number is the reference’s', () => {
    expect(pistonVelocity(7, 'co2', 20)).toBeCloseTo(7, 12);
  });

  it('relates the gases through their Schmidt numbers alone: k ∝ Sc^-½, so CO2 crosses a little slower than oxygen', () => {
    for (const temperature of TEMPERATURES) {
      const ratio = pistonVelocity(5, 'co2', temperature) / pistonVelocity(5, 'oxygen', temperature);
      expect(ratio).toBeCloseTo(Math.sqrt(schmidtNumber('oxygen', temperature) / schmidtNumber('co2', temperature)), 12);
      expect(ratio).toBeLessThan(1);
      expect(ratio).toBeGreaterThan(0.85);
    }
  });

  it('scales with the velocity it is quoted from', () => {
    expect(pistonVelocity(10, 'oxygen', 25)).toBeCloseTo(2 * pistonVelocity(5, 'oxygen', 25), 12);
  });
});

describe('surfaceDissipation', () => {
  it('is nothing in still water', () => {
    expect(surfaceDissipation({ ...SURFACE, flow: 0, air: 0 })).toBe(0);
  });

  it('adds the flow’s and the air’s power, each in proportion', () => {
    const flow = surfaceDissipation({ ...SURFACE, air: 0 });
    const air = surfaceDissipation({ ...SURFACE, flow: 0, air: 150 });
    expect(surfaceDissipation({ ...SURFACE, air: 150 })).toBeCloseTo(flow + air, 15);
    expect(surfaceDissipation({ ...SURFACE, flow: 2 * SURFACE.flow, air: 0 })).toBeCloseTo(2 * flow, 15);
    expect(surfaceDissipation({ ...SURFACE, flow: 0, air: 300 })).toBeCloseTo(2 * air, 15);
  });

  it('reads the return’s kinetic energy, so it goes with the square of its speed', () => {
    const faster = { ...config, returnVelocity: 2 * config.returnVelocity };
    expect(surfaceDissipation(SURFACE, faster)).toBeCloseTo(4 * surfaceDissipation(SURFACE), 15);
  });

  it('gives air released deeper more work to do, and the same power more to stir in less water', () => {
    const air = { ...SURFACE, flow: 0, air: 150 };
    expect(surfaceDissipation({ ...air, depth: 2 * air.depth })).toBeCloseTo(2 * surfaceDissipation(air), 15);
    expect(surfaceDissipation({ ...SURFACE, water: SURFACE.water / 2 })).toBeCloseTo(2 * surfaceDissipation(SURFACE), 15);
  });
});

describe('surfaceK600', () => {
  it('is the still surface’s where nothing stirs it', () => {
    expect(surfaceK600(0, 25)).toBe(config.stillPistonVelocity);
  });

  it('rises from the still value with no step, and ever more slowly', () => {
    const powers = [0, 1e-9, 1e-7, 1e-5, 1e-3, 1e-1];
    const velocities = powers.map((power) => surfaceK600(power, 25));
    for (let i = 1; i < velocities.length; i++) expect(velocities[i]).toBeGreaterThan(velocities[i - 1]!);
    expect(surfaceK600(1e-12, 25) - config.stillPistonVelocity).toBeLessThan(1e-3);
  });

  it('adds dissipation, not velocity: the fourth power less the still surface’s goes with the power', () => {
    const stirred = (power: number): number => surfaceK600(power, 25) ** 4 - config.stillPistonVelocity ** 4;
    expect(stirred(16e-5) / stirred(1e-5)).toBeCloseTo(16, 9);
    const calm = { ...config, stillPistonVelocity: 1e-6 };
    expect(surfaceK600(16e-5, 25, calm) / surfaceK600(1e-5, 25, calm)).toBeCloseTo(2, 9);
  });
});

describe('bubbleTransferUnits', () => {
  it('is the diffuser’s oxygen efficiency over the depth at standard conditions, and goes with the depth', () => {
    expect(bubbleTransferUnits('oxygen', 100, 20)).toBeCloseTo(config.bubbleTransferPerMetre, 12);
    expect(bubbleTransferUnits('oxygen', 50, 20)).toBeCloseTo(config.bubbleTransferPerMetre / 2, 12);
  });

  it('runs a soluble gas through more units in the same rise, by its solubility and its transfer velocity', () => {
    for (const temperature of TEMPERATURES) {
      const ratio = bubbleTransferUnits('co2', 40, temperature) / bubbleTransferUnits('oxygen', 40, temperature);
      const expected =
        (gasSolubility('co2', temperature) / gasSolubility('oxygen', temperature)) *
        (pistonVelocity(1, 'co2', temperature) / pistonVelocity(1, 'oxygen', temperature));
      expect(ratio).toBeCloseTo(expected, 9);
    }
  });
});

describe('exchangeRate', () => {
  it('is kLa across a bare surface: the gas’s transfer velocity over the surface, per volume of standing water', () => {
    const surface = { ...SURFACE, flow: 0, lid: 1 };
    const open = { ...config, airSideVelocity: 1e12 };
    const velocity = pistonVelocity(config.stillPistonVelocity, 'oxygen', 25);
    expect(exchangeRate('oxygen', surface, open)).toBeCloseTo((velocity * surface.area) / (surface.water * 1000), 9);
  });

  it('still exchanges in still water, faster with flow, faster again with air', () => {
    for (const gas of GASES) {
      expect(rateOf(gas, bare(still))).toBeGreaterThan(0);
      expect(rateOf(gas, bare(canister))).toBeGreaterThan(rateOf(gas, bare(still)));
      expect(rateOf(gas, bare(aerated))).toBeGreaterThan(rateOf(gas, bare(canister)));
    }
  });

  it('rises with every litre of flow and of air, starting from the still tank’s rate with no step', () => {
    for (const gas of GASES) {
      for (const lever of ['flow', 'air'] as const) {
        const none = exchangeRate(gas, { ...SURFACE, flow: 0, air: 0 }, config);
        expect(exchangeRate(gas, { ...SURFACE, flow: 0, air: 0, [lever]: 1e-9 }, config)).toBeCloseTo(none, 9);
        let last = none;
        for (let amount = 1; amount <= 2000; amount += 7) {
          const rate = exchangeRate(gas, { ...SURFACE, flow: 0, air: 0, [lever]: amount }, config);
          expect(rate).toBeGreaterThan(last);
          last = rate;
        }
      }
    }
  });

  it('exchanges a part-drained tank faster per litre: the same surface over less water', () => {
    const full = bare(canister);
    const half = produce(full, (draft) => void (draft.resources.water = draft.tank.capacity / 2));
    for (const gas of GASES) expect(rateOf(gas, half)).toBeGreaterThan(2 * rateOf(gas, full) * 0.999);
  });

  it('is continuous in capacity: no tank a litre larger exchanges more than a little differently', () => {
    for (const fittings of [still, canister, aerated, { filter: { enabled: true, type: 'sponge' } } as const]) {
      for (const gas of GASES) {
        let last = rateOf(gas, bare(fittings, 20));
        for (let capacity = 21; capacity <= 600; capacity++) {
          const rate = rateOf(gas, bare(fittings, capacity));
          expect(Math.abs(rate - last) / last).toBeLessThan(0.03);
          last = rate;
        }
      }
    }
  });

  it('gives a larger tank less exchange per litre under the same fittings: surface per litre falls', () => {
    for (const gas of GASES) expect(rateOf(gas, bare(canister, 300))).toBeLessThan(rateOf(gas, bare(canister, 40)));
  });

  it('strips CO2 with the air that brings oxygen, but never more than the air can carry away', () => {
    const quiet = { ...SURFACE, flow: 0, air: 0 };
    for (const air of [10, 150, 5000]) {
      const bubbled = { ...quiet, air };
      const calm = { ...config, surfaceEnergyShare: 1e-12 };
      const fromBubbles = exchangeRate('co2', bubbled, calm) - exchangeRate('co2', quiet, calm);
      expect(fromBubbles).toBeGreaterThan(0);
      expect(fromBubbles).toBeLessThan(air / (quiet.water * gasSolubility('co2', 25)));
      expect(exchangeRate('oxygen', bubbled, config)).toBeGreaterThan(exchangeRate('oxygen', quiet, config));
    }
  });

  it('lets a bubble fill with CO2 sooner than it empties of oxygen: more air buys oxygen longer than it strips CO2', () => {
    const gain = (gas: Gas): number =>
      exchangeRate(gas, { ...SURFACE, air: 150 }, config) / exchangeRate(gas, SURFACE, config);
    expect(gain('oxygen')).toBeGreaterThan(gain('co2'));
  });

  it('puts the lid’s air in series: less exchange the tighter it sits, CO2 losing the larger share', () => {
    const under = (gas: Gas, lid: number): number => exchangeRate(gas, { ...SURFACE, lid }, config);
    for (const gas of GASES) {
      expect(under(gas, 0.75)).toBeLessThan(under(gas, 1));
      expect(under(gas, 0.25)).toBeLessThan(under(gas, 0.75));
      expect(under(gas, 0.25)).toBeGreaterThan(0.5 * under(gas, 1));
    }
    expect(under('co2', 0.25) / under('co2', 1)).toBeLessThan(under('oxygen', 0.25) / under('oxygen', 1));
  });

  it('seals: no air over the water, no exchange — until air is pumped through it', () => {
    for (const gas of GASES) {
      expect(exchangeRate(gas, { ...SURFACE, lid: 0 }, config)).toBe(0);
      expect(rateOf(gas, bare({ ...canister, lid: { type: 'sealed' } }))).toBe(0);
      const pumped = exchangeRate(gas, { ...SURFACE, lid: 0, air: 150 }, config);
      expect(pumped).toBeGreaterThan(0);
      expect(pumped).toBeLessThan(exchangeRate(gas, { ...SURFACE, air: 150 }, config));
    }
  });

  it('balances the headspace under a sealed lid: the air pumped in carries out what the surface and the bubbles give it', () => {
    const open = { ...config, airSideVelocity: 1e15 };
    for (const gas of GASES) {
      for (const air of [20, 150, 2000]) {
        for (const share of [config.surfaceEnergyShare, 1]) {
          const stirred = { ...config, surfaceEnergyShare: share };
          const sealed = { ...SURFACE, lid: 0, air };
          const solubility = gasSolubility(gas, sealed.temperature);
          const surface = exchangeRate(gas, { ...sealed, lid: 1 }, { ...open, surfaceEnergyShare: share, bubbleTransferPerMetre: 1e-15 });
          const bubbles = exchangeRate(gas, { ...sealed, lid: 1 }, { ...open, surfaceEnergyShare: share }) - surface;
          const sweep = air / sealed.water;

          // The headspace's excess over the room, in water's units, at a unit gap in the water:
          // what the surface gives on the gap left, plus the bubbles', is what the sweep carries off.
          let low = 0;
          let high = 1;
          for (let step = 0; step < 200; step++) {
            const excess = (low + high) / 2;
            if (surface * (1 - excess) + bubbles > (sweep * excess) / solubility) low = excess;
            else high = excess;
          }
          const carried = (sweep * low) / solubility;
          const rate = exchangeRate(gas, sealed, stirred);
          expect(rate).toBeCloseTo(carried, 9);
          expect(rate).toBeLessThanOrEqual(sweep / solubility);
          expect(rate).toBeLessThan(surface + bubbles);
        }
      }
    }
  });

  it('carries out all the pumped air can hold once the water gives it more than that', () => {
    const eager = { ...config, surfaceEnergyShare: 1, returnVelocity: 3, bubbleTransferPerMetre: 0.1 };
    const sealed = { ...SURFACE, lid: 0, air: 5, flow: 5000 };
    const limit = sealed.air / (sealed.water * gasSolubility('co2', sealed.temperature));
    expect(exchangeRate('co2', sealed, eager) / limit).toBeGreaterThan(0.95);
    expect(exchangeRate('co2', sealed, eager)).toBeLessThanOrEqual(limit);
  });

  it('is nothing for a tank with no water', () => {
    for (const gas of GASES) expect(exchangeRate(gas, { ...SURFACE, water: 0, depth: 0 }, config)).toBe(0);
  });
});

describe('exchangeGases', () => {
  const co2Of = (effects: Effect[]): number =>
    effects.flatMap((effect) => (effect.resource === 'co2' ? [effect.delta] : []))[0] ?? 0;
  const oxygenOf = (effects: Effect[]): number =>
    effects.flatMap((effect) => (effect.resource === 'oxygen' ? [effect.delta] : []))[0] ?? 0;

  it('relaxes each gas exactly over the hour where nothing else moves it', () => {
    const tank = produce(bare(aerated), (draft) => {
      draft.resources.oxygen = 2;
      draft.resources.co2 = 30;
    });
    const effects = exchangeGases(tank, DEFAULT_CONFIG, tank.resources, []);
    for (const gas of GASES) {
      const { rate, equilibrium } = gasRelaxation(tank, gas, config);
      const moved = gas === 'oxygen' ? oxygenOf(effects) : co2Of(effects);
      expect(moved).toBeCloseTo((equilibrium - tank.resources[gas]) * -Math.expm1(-rate), 12);
    }
    expect(oxygenOf(effects)).toBeGreaterThan(0);
    expect(co2Of(effects)).toBeLessThan(0);
  });

  it('moves nothing in water level with the air', () => {
    const tank = produce(bare(aerated), (draft) => {
      for (const gas of GASES) draft.resources[gas] = gasEquilibrium(gas, draft.resources.temperature);
    });
    expect(exchangeGases(tank, DEFAULT_CONFIG, tank.resources, [])).toEqual([]);
  });

  it('reads what the hour’s earlier stages moved off the water as the hour began, and the tier’s own off its effects', () => {
    const tank = produce(bare(canister), (draft) => void (draft.resources.co2 = 20));
    const { rate, equilibrium } = gasRelaxation(tank, 'co2', config);
    const began = { ...tank.resources, co2: 14 };
    const rot: Effect = { tier: 'passive', resource: 'co2', delta: 0.5, source: 'decomposition' };
    expect(co2Of(exchangeGases(tank, DEFAULT_CONFIG, began, [rot]))).toBeCloseTo(
      hourlyExchange(20, equilibrium, rate, 6, 0.5),
      12
    );
  });

  it('never carries a gas across its equilibrium, however fast the exchange', () => {
    const fast = { ...DEFAULT_CONFIG, gasExchange: { ...config, stillPistonVelocity: 4, surfaceEnergyShare: 1, returnVelocity: 3 } };
    for (const start of [0, 0.5, 5, 40, 100]) {
      const tank = produce(bare({ filter: { enabled: true, type: 'sponge' }, airPump: { enabled: true } }, 20), (draft) => {
        draft.resources.co2 = start;
        draft.resources.oxygen = Math.min(start, 20);
      });
      const effects = exchangeGases(tank, fast, tank.resources, []);
      for (const gas of GASES) {
        const equilibrium = gasEquilibrium(gas, tank.resources.temperature);
        const after = tank.resources[gas] + (gas === 'oxygen' ? oxygenOf(effects) : co2Of(effects));
        expect(Math.sign(after - equilibrium) * Math.sign(tank.resources[gas] - equilibrium)).toBeGreaterThanOrEqual(0);
        expect(Math.abs(after - equilibrium)).toBeLessThanOrEqual(Math.abs(tank.resources[gas] - equilibrium));
      }
    }
  });
});

describe('a tank over hours', () => {
  /** mg/L the spores landing in even an unlit, unstocked tank may move a gas by. */
  const LIFE = 0.02;
  const STEADY_ROOM = withTunable(DEFAULT_CONFIG, 'temperature.roomDailySwing', 0);

  const hours = (start: SimulationState, count: number): SimulationState[] => {
    const states = [start];
    for (let hour = 0; hour < count; hour++) states.push(tick(states[states.length - 1]!, STEADY_ROOM));
    return states;
  };

  it('re-aerates de-oxygenated water monotonically, never past saturation, and sooner the more the surface moves', () => {
    const hoursTo = (fittings: Partial<SimulationConfig>): number => {
      const run = hours(produce(bare(fittings), (draft) => void (draft.resources.oxygen = 0)), 400);
      const saturation = calculateO2Saturation(25);
      for (let hour = 1; hour < run.length; hour++) {
        expect(run[hour]!.resources.oxygen).toBeGreaterThanOrEqual(run[hour - 1]!.resources.oxygen - LIFE);
        expect(run[hour]!.resources.oxygen).toBeLessThanOrEqual(saturation + LIFE);
      }
      return run.findIndex((state) => state.resources.oxygen >= 0.9 * saturation);
    };
    const [slow, filtered, bubbled] = [hoursTo(still), hoursTo(canister), hoursTo(aerated)];
    expect(bubbled).toBeGreaterThan(0);
    expect(filtered).toBeGreaterThan(bubbled);
    expect(slow).toBeGreaterThan(filtered);
  });

  it('loses injected CO2 toward the room’s level without crossing it or ringing, at any aeration', () => {
    for (const fittings of [canister, aerated, { filter: { enabled: true, type: 'sponge' }, airPump: { enabled: true } } as const]) {
      for (const capacity of [20, 150]) {
        const run = hours(produce(bare(fittings, capacity), (draft) => void (draft.resources.co2 = 30)), 72);
        const equilibrium = calculateCo2Equilibrium(25);
        for (let hour = 1; hour < run.length; hour++) {
          expect(run[hour]!.resources.co2).toBeLessThanOrEqual(run[hour - 1]!.resources.co2 + LIFE);
          expect(run[hour]!.resources.co2).toBeGreaterThanOrEqual(equilibrium - LIFE);
        }
      }
    }
  });

  it('holds an injected tank where the surface loses what the injector meters — the room’s level plus injection over kLa — and lower under an air stone', () => {
    const held = (fittings: Partial<SimulationConfig>): number => {
      const injecting = bare({
        ...fittings,
        co2Generator: { enabled: true, bubbleRate: 1, schedule: { startHour: 0, duration: 24 } },
      });
      const last = hours(injecting, 300)[300]!;
      const { rate, equilibrium } = gasRelaxation(last, 'co2', config);
      const injected = calculateCo2Injection(1, last.resources.water);
      expect(last.resources.co2 / (equilibrium + injected / rate)).toBeCloseTo(1, 2);
      return last.resources.co2;
    };
    expect(held(aerated)).toBeLessThan(held(canister));
  });
});
