import { describe, it, expect, vi } from 'vitest';
import { produce } from 'immer';
import { createSimulation } from '../create-simulation.js';
import type { SimulationState } from '../state.js';
import { runHour, tick, type Hour } from '../tick.js';
import type { Effect } from '../core/effects.js';
import { portion } from '../core/organics.js';
import { hourlyDraw, monodFactor } from '../core/kinetics.js';
import { sum } from '../core/sum.js';
import { calculateO2Saturation } from '../core/gases.js';
import { exchangeRates, gasHours, hourEnd } from '../systems/gas-exchange.js';
import { decomposition, openRot, poolShares, rotIn, ROT_OXYGEN_HALF_SATURATION } from '../systems/decomposition.js';
import { ALGAE_KINDS } from '../algae/index.js';
import { spawnsAt } from '../systems/brood.js';
import { OXYGEN_EDGE } from '../livestock/tolerance.js';
import { bloomAt } from './blooms.js';
import { fishRecord, holdingEggs } from './fish.js';
import { stockColony } from '../livestock/colonies/body.js';
import { plantRecord } from './plant.js';
import { LEAN, ofFood } from './organics.js';
import { airless, underAir } from './air.js';
import type * as GasExchange from '../systems/gas-exchange.js';
import type { Conditions } from '../conditions.js';
vi.mock('../systems/gas-exchange.js', async (original) => {
  const actual = await original<typeof GasExchange>();
  return { ...actual, gasHours: (tank: SimulationState, conditions: Conditions): GasExchange.GasHours => underAir(tank, actual.gasHours(tank, conditions)) };
});

/** A dark, crowded, unfiltered tank with food rotting in it: fish, plants, blooms, rot and both guilds all breathing. */
function crowded(oxygen: number, food = 5, fish = 20): SimulationState {
  return produce(createSimulation({ tankCapacity: 40, light: { enabled: false }, substrate: { type: 'gravel' }, filter: { enabled: false } }, 1), (draft) => {
    draft.equipment.lid.type = 'sealed';
    draft.fish = Array.from({ length: fish }, (_, i) =>
      fishRecord({ id: `f${i}`, species: 'guppy', sex: i % 2 ? 'male' : 'female', gut: ofFood(0.01) })
    );
    draft.fish = draft.fish.map((f) => holdingEggs(f, 3));
    draft.colonies = [stockColony('pest_snail', 400), stockColony('nerite', 10)];
    draft.clutches = [{ id: 'due', species: 'neon_tetra', eggs: 80, development: 1 }];
    draft.plants = ['a', 'b', 'c'].map((id) => plantRecord({ id, species: 'amazon_sword', size: 80 }));
    for (const kind of ALGAE_KINDS) draft.algae[kind] = bloomAt(draft, kind, 40);
    draft.resources.food = ofFood(food);
    draft.resources.waste = portion(LEAN, food);
    draft.resources.ammonia = 5 * draft.resources.water;
    draft.resources.nitrite = 2 * draft.resources.water;
    draft.resources.surfaceComammox = 5000;
    draft.resources.surfaceNob = 5000;
    draft.resources.oxygen = oxygen;
  });
}

const oxygenOf = (effects: readonly Effect[]): number =>
  sum(effects.flatMap((effect) => (effect.resource === 'oxygen' ? [effect.delta] : [])));

/** mg/L everything in the hour took from the water, net of what the flora made. */
const drawn = ({ source }: Hour): number => -source.oxygen;

describe('the oxygen an hour breathes', () => {
  it.each([
    ['open', (hour: () => void): void => hour()],
    ['sealed', airless],
  ])('is never more than the %s water and the air offer, however hard everything draws, with no floor to stop it', (_name, under) => under(() => {
    for (const start of [0, 0.01, 0.5, 8]) {
      for (const food of [1, 50, 500]) {
        const tank = crowded(start, food);
        const hour = runHour(tank);
        const left = hourEnd(gasHours(hour.opened, hour.conditions).oxygen, -drawn(hour));
        expect(left).toBeGreaterThanOrEqual(0);
        expect(hour.end.resources.oxygen).toBeCloseTo(left, 12);
      }
    }
  }));

  it('is read at the level it leaves, whatever spawns, hatches or dies in it', () => {
    for (const start of [0.5, 3, 8]) {
      const tank = produce(crowded(start), (draft) => {
        draft.fish.push(fishRecord({ id: 'old', survivalDraw: 1 }));
        draft.clutches.push({ id: 'carried', species: 'guppy', eggs: 12, development: 0.5, motherId: 'f0' });
        draft.fish[0].health = 0.001;
        draft.fish[0].budget.reserve = 0;
      });
      const { oxygen, end } = runHour(tank);
      expect(end.resources.oxygen / oxygen).toBeCloseTo(1, 4);
      const events = end.logs.slice(tank.logs.length).map((log) => log.event);
      for (const event of ['eggs-laid', 'eggs-hatched', 'fish-died']) expect(events).toContain(event);
    }
  });

  it('is all taken where the draws outrun what is offered, each keeping to its own response', () => {
    const tank = crowded(0.5, 500);
    const hour = airless(() => runHour(tank));
    expect(drawn(hour)).toBeGreaterThan(0.99 * tank.resources.oxygen);

    const rot = (oxygen: number): number => -oxygenOf(decomposition(rotIn(openRot(hour.afterBreath, hour.conditions), hour.afterBreath), hour.afterBreath, oxygen, oxygen));
    const aerobic = (oxygen: number): number => monodFactor(oxygen, ROT_OXYGEN_HALF_SATURATION);
    expect(rot(hour.oxygen) / rot(2 * hour.oxygen)).toBeCloseTo(aerobic(hour.oxygen) / aerobic(2 * hour.oxygen), 1);
    expect(hour.livestock.fish[0]!.hour.pace.omega).toBeLessThan(monodFactor(hour.oxygen, 0.5));
  });

  it('burns nothing in anyone without any', () => {
    const hour = airless(() => runHour(crowded(0)));
    expect(hour.oxygen).toBe(0);
    expect(drawn(hour)).toBeCloseTo(0, 15);
    expect(hour.transfers.filter(({ cause }) => cause === 'fish-respiration' || cause === 'fish-broods')).toEqual([]);
    for (const { hour: { fluxes }, vitality } of hour.livestock.fish) {
      expect(fluxes.shortfall).toBeCloseTo(fluxes.owed, 15);
      expect(vitality.newCondition).toBeLessThan(100);
    }
  });

  it('holds a steady tank where it stands, though the air turns it over more than once an hour', () => {
    const aired = produce(crowded(0, 0, 40), (draft) => {
      draft.equipment.airPump.enabled = true;
      draft.clutches = [{ id: 'carried', species: 'guppy', eggs: 20, development: 0.2, motherId: 'f0' }];
      draft.plants = [];
      draft.fish = draft.fish.map((f) => ({ ...f, gut: ofFood(0) }));
    });
    let low = 0;
    let high = calculateO2Saturation(aired.resources.temperature);
    const at = (oxygen: number): SimulationState => produce(aired, (draft) => void (draft.resources.oxygen = oxygen));
    for (let step = 0; step < 40; step++) {
      const mid = (low + high) / 2;
      if (runHour(at(mid)).end.resources.oxygen > mid) low = mid;
      else high = mid;
    }
    const steady = runHour(at(low));
    const { opened, conditions } = steady;
    const { oxygen: rate } = exchangeRates(opened, conditions);
    const saturation = calculateO2Saturation(opened.resources.temperature);

    expect(hourlyDraw(rate)).toBeGreaterThan(0.6);
    expect(steady.oxygen / low).toBeCloseTo(1, 5);
    expect((saturation - drawn(steady) / rate) / low).toBeCloseTo(1, 5);
  });

  it('lets a ready bout spawn the hour it is ready, in an airy tank, and moves no gas doing it', () => {
    const pair = (eggs: number): SimulationState =>
      produce(createSimulation({ tankCapacity: 40 }, 1), (draft) => {
        const female = fishRecord({ id: 'she', sex: 'female' });
        draft.fish = [holdingEggs(female, eggs), holdingEggs(fishRecord({ id: 'he' }), 60)];
        draft.resources.oxygen = 8;
      });
    const bout = spawnsAt('neon_tetra');
    const spawning = runHour(pair(bout + 0.5));
    const waiting = runHour(pair(0.9 * bout));
    expect(spawning.end.clutches).toHaveLength(1);
    expect(spawning.end.clutches[0]!.eggs).toBeGreaterThanOrEqual(bout);
    expect(waiting.end.clutches).toHaveLength(0);
    expect(spawning.end.resources.oxygen / spawning.oxygen).toBeCloseTo(1, 4);
    expect(spawning.bodies.effects.map(({ resource }) => resource)).toEqual(['waste']);
  });

  it('is drawn by a clutch evenly over its incubation, none of it left for the hatch', () => {
    let state = produce(createSimulation({ tankCapacity: 40 }, 1), (draft) => {
      draft.clutches = [{ id: 'c', species: 'corydoras', eggs: 10_000, development: 0 }];
    });
    const drawnPerEgg: number[] = [];
    for (let hatched = false; !hatched; ) {
      const eggs = state.clutches[0].eggs;
      const hour = runHour(state);
      drawnPerEgg.push(-oxygenOf(hour.transfers.filter(({ cause }) => cause === 'fish-broods')) / eggs);
      state = hour.end;
      hatched = state.clutches.length === 0;
    }
    expect(drawnPerEgg.length).toBeGreaterThan(48);
    const steady = drawnPerEgg.slice(0, -1);
    expect(Math.max(...steady) / Math.min(...steady)).toBeLessThan(1.05);
    expect(drawnPerEgg.at(-1)!).toBeLessThanOrEqual(steady.at(-1)! * 1.001);
  });

  it('settles a hatch and a death once each, however many times it runs the hour', () => {
    const tank = produce(crowded(0.5), (draft) => {
      draft.fish.push(fishRecord({ id: 'old', survivalDraw: 1 }));
    });
    const { end } = runHour(tank);
    const events = end.logs.slice(tank.logs.length).map((log) => log.event);
    expect(events.filter((event) => event === 'eggs-hatched')).toHaveLength(1);
    expect(events.filter((event) => event === 'fish-died')).toHaveLength(tank.fish.filter((f) => !end.fish.some(({ id }) => id === f.id)).length);
    expect(new Set(end.fish.map((f) => f.id)).size).toBe(end.fish.length);
    expect(runHour(tank).end).toEqual(end);
  });

  it('charges a fish for the air it breathed the hour on, not the water it opened on', () => {
    const { livestock, oxygen } = airless(() => runHour(crowded(8, 500)));
    expect(oxygen).toBeLessThan(OXYGEN_EDGE / 4);
    for (const { vitality: { breakdown } } of livestock.fish) {
      expect(breakdown.stressors.find(({ key }) => key === 'oxygen')!.amount).toBeGreaterThan(0);
      expect(breakdown.benefits.find(({ key }) => key === 'oxygen')!.amount).toBe(0);
    }
  });

  it('rots on what it could not get aerobically at the anaerobic share, more of it the harder the pools press', () => {
    const anaerobicPart = (food: number): number => {
      const { afterBreath, conditions, oxygen } = runHour(crowded(8, food));
      const shares = poolShares('food', { temperature: afterBreath.resources.temperature, oxygen }, afterBreath, conditions);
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
