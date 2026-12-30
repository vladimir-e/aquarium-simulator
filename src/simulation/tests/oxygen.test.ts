import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import { createSimulation, type SimulationState } from '../state.js';
import { DEFAULT_CONFIG, type TunableConfig } from '../config/index.js';
import { runHour, tick, type Hour } from '../tick.js';
import type { Effect } from '../core/effects.js';
import { portion } from '../core/organics.js';
import { hourlyDraw, monodFactor } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { calculateO2Saturation } from '../core/gases.js';
import { exchangeRates, gasHours, hourEnd } from '../systems/gas-exchange.js';
import { decompositionSystem, poolShares } from '../systems/decomposition.js';
import { nitrogenCycleSystem } from '../systems/nitrogen-cycle.js';
import { ALGAE_KINDS } from '../algae/index.js';
import { bloomAt } from './blooms.js';
import { fishRecord, holdingEggs } from './fish.js';
import { plantRecord } from './plant.js';
import { LEAN, ofFood } from './organics.js';

const config = DEFAULT_CONFIG;
const SEALED: TunableConfig = {
  ...config,
  gasExchange: { ...config.gasExchange, stillFilm: Number.MAX_VALUE, briskFilm: Number.MAX_VALUE, bubbleTransfer: 0 },
};

/** A dark, crowded, unfiltered tank with food rotting in it: fish, plants, blooms, rot and both guilds all breathing. */
function crowded(oxygen: number, food = 5, fish = 20): SimulationState {
  return produce(createSimulation({ tankCapacity: 40, light: { enabled: false }, substrate: { type: 'gravel' }, filter: { enabled: false } }, undefined, 1), (draft) => {
    draft.equipment.lid.type = 'sealed';
    draft.fish = Array.from({ length: fish }, (_, i) =>
      fishRecord({ id: `f${i}`, species: 'guppy', sex: i % 2 ? 'male' : 'female', gut: ofFood(0.01) })
    );
    draft.fish = draft.fish.map((f) => holdingEggs(f, 3));
    draft.clutches = [{ id: 'due', species: 'neon_tetra', eggs: 80, development: 0.9999 }];
    draft.plants = ['a', 'b', 'c'].map((id) => plantRecord({ id, species: 'amazon_sword', size: 80 }));
    for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 40);
    draft.resources.food = ofFood(food);
    draft.resources.waste = portion(LEAN, food);
    draft.resources.ammonia = 5 * draft.resources.water;
    draft.resources.nitrite = 2 * draft.resources.water;
    draft.resources.surfaceAob = 5000;
    draft.resources.surfaceNob = 5000;
    draft.resources.oxygen = oxygen;
  });
}

const oxygenOf = (effects: readonly Effect[]): number =>
  sum(effects.flatMap((effect) => (effect.resource === 'oxygen' ? [effect.delta] : [])));

const passiveOxygen = ({ living, oxygen }: Hour, cfg = config): number =>
  oxygenOf([...decompositionSystem.update(living, cfg, oxygen), ...nitrogenCycleSystem.update(living, cfg, oxygen)]);

/** mg/L everything in the hour took from the water, net of what the flora made. */
const drawn = (hour: Hour, cfg = config): number =>
  -(oxygenOf([...hour.flora.effects, ...hour.livestock.effects, ...hour.bodies.effects]) + passiveOxygen(hour, cfg));

describe('the oxygen an hour breathes', () => {
  it.each([
    ['open', config],
    ['sealed', SEALED],
  ])('is never more than the %s water and the air offer, however hard everything draws, with no floor to stop it', (_name, cfg) => {
    for (const start of [0, 0.01, 0.5, 8]) {
      for (const food of [1, 50, 500]) {
        const tank = crowded(start, food);
        const hour = runHour(tank, cfg);
        const left = hourEnd(gasHours(hour.settled, cfg.gasExchange).oxygen, -drawn(hour, cfg));
        expect(left).toBeGreaterThanOrEqual(0);
        expect(hour.end.resources.oxygen).toBeCloseTo(left, 12);
      }
    }
  });

  it('is read at the level it leaves, where nothing but rates draws on it', () => {
    for (const start of [0.5, 3, 8]) {
      const tank = produce(crowded(start), (draft) => void (draft.clutches = []));
      const { oxygen, end } = runHour(tank, config);
      expect(end.resources.oxygen / oxygen).toBeCloseTo(1, 5);
    }
  });

  it('is all taken where the draws outrun what is offered, each keeping to its own response', () => {
    const tank = crowded(0.5, 500);
    const hour = runHour(tank, SEALED);
    expect(drawn(hour, SEALED)).toBeGreaterThan(0.99 * tank.resources.oxygen);

    const rot = (oxygen: number): number => -oxygenOf(decompositionSystem.update(hour.living, SEALED, oxygen));
    const { oxygenHalfSaturation } = SEALED.decomposition;
    const aerobic = (oxygen: number): number => monodFactor(oxygen, oxygenHalfSaturation);
    expect(rot(hour.oxygen) / rot(2 * hour.oxygen)).toBeCloseTo(aerobic(hour.oxygen) / aerobic(2 * hour.oxygen), 1);
    expect(hour.livestock.hours[0]!.pace.omega).toBeLessThan(monodFactor(hour.oxygen, 0.5));
  });

  it('burns nothing in anyone without any', () => {
    const hour = runHour(crowded(0), SEALED);
    expect(hour.oxygen).toBe(0);
    expect(drawn(hour, SEALED)).toBeCloseTo(0, 15);
    expect(hour.livestock.burned + hour.bodies.burned).toBe(0);
    for (const { fluxes } of hour.livestock.hours) expect(fluxes.shortfall).toBeCloseTo(fluxes.owed, 15);
    for (const { newCondition } of hour.livestock.vitalities) expect(newCondition).toBeLessThan(100);
  });

  it('holds a steady tank where it stands, though the air turns it over more than once an hour', () => {
    const aired = produce(crowded(0, 0, 40), (draft) => {
      draft.equipment.airPump.enabled = true;
      draft.clutches = [];
      draft.plants = [];
      draft.fish = draft.fish.map((f) => ({ ...f, sex: 'male', gut: ofFood(0), budget: { ...f.budget, broodBuffer: 0 } }));
    });
    let low = 0;
    let high = calculateO2Saturation(aired.resources.temperature);
    const at = (oxygen: number): SimulationState => produce(aired, (draft) => void (draft.resources.oxygen = oxygen));
    for (let step = 0; step < 40; step++) {
      const mid = (low + high) / 2;
      if (runHour(at(mid), config).end.resources.oxygen > mid) low = mid;
      else high = mid;
    }
    const steady = runHour(at(low), config);
    const { settled } = steady;
    const { oxygen: rate } = exchangeRates(settled, config.gasExchange);
    const saturation = calculateO2Saturation(settled.resources.temperature);

    expect(hourlyDraw(rate)).toBeGreaterThan(0.6);
    expect(steady.oxygen / low).toBeCloseTo(1, 5);
    expect((saturation - drawn(steady) / rate) / low).toBeCloseTo(1, 5);
  });

  it('rots on what it could not get aerobically at the anaerobic share, more of it the harder the pools press', () => {
    const anaerobicPart = (food: number): number => {
      const { living, oxygen } = runHour(crowded(8, food), config);
      const shares = poolShares('food', { temperature: living.resources.temperature, oxygen }, living);
      return shares.anaerobic / (shares.aerobic + shares.anaerobic);
    };
    expect(anaerobicPart(500)).toBeGreaterThan(anaerobicPart(20));
    expect(anaerobicPart(20)).toBeGreaterThan(anaerobicPart(1));
  });

  it('runs the same crowded week from the same seed', () => {
    const week = (): SimulationState => {
      let state = crowded(8);
      for (let hour = 0; hour < 24 * 7; hour++) state = tick(state);
      return state;
    };
    expect(week()).toEqual(week());
  });
});
