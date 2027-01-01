import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import {
  alertLines,
  applyAction,
  createSimulation,
  getKhMass,
  getMassFromPpm,
  getPpm,
  nitrifyTank,
  runHour,
  BACTERIA_PER_CM2,
  FILTER_SURFACE,
  type Effect,
  type Hour,
  type Nitrifier,
  tankConditions,
  type SimulationState,
  type Organics,
} from '../simulation/index.js';
import { isCycled } from './index.js';

const empty = createSimulation({ tankCapacity: 200 }, 2026);
const fedWith = (amount: number, state = empty): SimulationState => applyAction(state, { type: 'feed', amount }).state;
const neon = applyAction(empty, { type: 'addFish', species: 'neon_tetra' }).state;

const cycled = (state: SimulationState): boolean => isCycled(state, runHour(state));

interface Held extends Partial<Record<Nitrifier, number>> {
  ammonia?: number;
  nitrite?: number;
}

const KEYS = {
  nitrosomonas: ['surfaceNitrosomonas', 'mediaNitrosomonas'],
  comammox: ['surfaceComammox', 'mediaComammox'],
  nob: ['surfaceNob', 'mediaNob'],
} as const satisfies Record<Nitrifier, readonly string[]>;

/** So many grams of organic matter at food's recipe. */
const ofFood = (amount: number): Organics => applyAction(empty, { type: 'feed', amount }).state.resources.food;

/** A bare-bottomed tank with each kind at a share of what its glass and its media have room for, its toxins in ppm. */
function holding(state: SimulationState, { ammonia = 0, nitrite = 0, ...kinds }: Held): SimulationState {
  const rooms = [tankConditions(state).surface, FILTER_SURFACE[state.equipment.filter.type]].map((cm2) => cm2 * BACTERIA_PER_CM2);
  return produce(state, ({ resources }) => {
    for (const [kind, share] of Object.entries(kinds) as [Nitrifier, number][]) {
      KEYS[kind].forEach((key, i) => void (resources[key] = share * rooms[i]!));
    }
    resources.ammonia = getMassFromPpm(ammonia, resources.water);
    resources.nitrite = getMassFromPpm(nitrite, resources.water);
  });
}

describe('a cycled tank', () => {
  it('is one with its colonies grown, and not a new one', () => {
    expect(cycled(empty)).toBe(false);
    expect(cycled(holding(empty, { comammox: 0.1, nob: 0.1 }))).toBe(true);
  });

  it('is not one where nitrite stands, however big the colonies', () => {
    expect(cycled(holding(empty, { comammox: 1, nob: 1, nitrite: 5 }))).toBe(false);
  });

  it('is judged on free ammonia, so acid water is cycled on a total that alkaline water is not', () => {
    const at = (dkh: number): boolean =>
      cycled(
        produce(holding(empty, { comammox: 0.5, nob: 0.5, ammonia: 0.44 }), ({ resources }) => {
          resources.kh = getKhMass(dkh, resources.water);
        })
      );
    expect(at(0.3)).toBe(true);
    expect(at(8)).toBe(false);
  });

  it('is not one faded to nothing, its toxins at zero', () => {
    expect(cycled(holding(empty, { comammox: 1e-9, nob: 1e-9 }))).toBe(false);
  });

  const keptAlkaline = (state: SimulationState): SimulationState =>
    produce(state, ({ resources }) => void (resources.kh = getKhMass(15, resources.water)));

  it('is not one whose colonies could take its load, but only off more ammonia than is harmless to what lives there', () => {
    const shrimp = applyAction(empty, { type: 'addColony', species: 'cherry_shrimp', count: 10 }).state;
    const fed = keptAlkaline(fedWith(3, shrimp));
    expect(cycled(holding(fed, { nitrosomonas: 0.11, nob: 0.9 }))).toBe(false);
    expect(cycled(holding(fed, { nitrosomonas: 0.3, nob: 0.9 }))).toBe(true);
  });

  it('is judged on a meal by the day it releases over, not by its first hour kept up', () => {
    const grown = (state: SimulationState): SimulationState => holding(state, { nitrosomonas: 0.4, nob: 0.5 });
    const wasted = (grams: number): SimulationState => produce(empty, (draft) => void (draft.resources.waste = ofFood(grams)));
    const released = (state: SimulationState): number =>
      runHour(state).transfers.reduce((mg, { resource, cause, delta }) => (resource === 'ammonia' && cause === 'decomposition' ? mg + (delta as number) : mg), 0);

    const meal = fedWith(3);
    const lasting = wasted(released(meal) / released(wasted(1)));
    expect(released(lasting)).toBeCloseTo(released(meal), 1);
    expect(cycled(grown(meal))).toBe(true);
    expect(cycled(grown(lasting))).toBe(false);
  });

  it('is not one whose colonies are too few for its load', () => {
    const fed = fedWith(5);
    const colonies = { comammox: 0.05, nob: 0.9 };
    expect(cycled(holding(empty, colonies))).toBe(true);
    expect(cycled(holding(fed, colonies))).toBe(false);
    expect(cycled(holding(fed, { comammox: 0.9, nob: 0.9 }))).toBe(true);
  });

  it('is not one whose colonies sit where too little of the load is delivered to them', () => {
    const grown = holding(fedWith(3), { comammox: 0.9, nob: 0.9 });
    const buried = produce(grown, ({ equipment, resources }) => {
      equipment.substrate.type = 'gravel';
      for (const key of ['Comammox', 'Nob'] as const) {
        resources[`bed${key}`] = resources[`media${key}`] + resources[`surface${key}`];
        resources[`media${key}`] = 0;
        resources[`surface${key}`] = 0;
      }
    });
    expect(cycled(grown)).toBe(true);
    expect(cycled(buried)).toBe(false);
  });

  it('is judged on its load net of what the plants and the blooms take', () => {
    const fed = holding(fedWith(3), { comammox: 0.05, nob: 0.9 });
    const hour = runHour(fed);
    const minted = hour.transfers.find(({ resource, part }) => resource === 'ammonia' && part === 'food')!;
    const taking = (share: number): Hour => ({
      ...hour,
      transfers: [...hour.transfers, { ...minted, cause: 'uptake', part: 'plants', delta: -share * (minted.delta as number) } as Effect],
    });
    expect(isCycled(fed, taking(0))).toBe(false);
    expect(isCycled(fed, taking(1))).toBe(true);
    expect(isCycled(fed, taking(2))).toBe(true);
  });

  it('is a Nitrosomonas-led one only where its nitrite comes to rest under the line', () => {
    const nitriteAtRest = (state: SimulationState): number => {
      const { afterBreath, conditions, oxygen, transfers } = runHour(state);
      const load = transfers.reduce((sum, { resource, cause, delta }) => (resource === 'ammonia' && cause !== 'nitrogen-cycle-aob' ? sum + (delta as number) : sum), 0);
      let [ammonia, nitrite] = [0, 0];
      for (let hour = 0; hour < 24 * 120; hour++) {
        ammonia += load;
        const chain = nitrifyTank({ ...afterBreath, resources: { ...afterBreath.resources, ammonia, nitrite } }, conditions, oxygen);
        ammonia -= chain.ammoniaConsumed;
        nitrite += chain.nitriteProduced - chain.nitriteConsumed;
      }
      return getPpm(nitrite, afterBreath.resources.water);
    };
    const fouled = produce(empty, (draft) => void (draft.resources.waste = ofFood(0.5)));
    const verdicts = [0.005, 0.01, 0.02, 0.04, 0.08, 0.16].map((nob) => {
      const state = holding(fouled, { nitrosomonas: 0.5, nob });
      return { cycled: cycled(state), rests: nitriteAtRest(state) < alertLines(state).nitrite };
    });
    expect(verdicts.map(({ cycled }) => cycled)).toEqual(verdicts.map(({ rests }) => rests));
    expect(new Set(verdicts.map(({ rests }) => rests)).size).toBe(2);
  });

  it('is one of comammox alone, which clear their own nitrite, and not of Nitrosomonas alone', () => {
    expect(cycled(holding(fedWith(0.5, neon), { comammox: 0.2 }))).toBe(true);
    expect(cycled(holding(fedWith(0.5, neon), { nitrosomonas: 0.2 }))).toBe(false);
  });

  it('is not a dry one', () => {
    expect(cycled(produce(holding(empty, { comammox: 1, nob: 1 }), (draft) => void (draft.resources.water = 0)))).toBe(false);
  });
});
