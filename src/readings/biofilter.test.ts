import { describe, it, expect } from 'vitest';
import { produce } from 'immer';
import {
  DEFAULT_CONFIG,
  alertLines,
  applyAction,
  atRecipe,
  createSimulation,
  getFilterSurface,
  getKhMass,
  getMassFromPpm,
  getPpm,
  nitrifyTank,
  runHour,
  type Nitrifier,
  type SimulationState,
} from '../simulation/index.js';
import { isCycled } from './index.js';

const config = DEFAULT_CONFIG;
const empty = createSimulation({ tankCapacity: 200 }, 2026);
const fedWith = (amount: number, state = empty): SimulationState => applyAction(state, { type: 'feed', amount }).state;
const neon = applyAction(empty, { type: 'addFish', species: 'neon_tetra' }).state;

const cycled = (state: SimulationState): boolean => isCycled(state, runHour(state, config), config);

interface Held extends Partial<Record<Nitrifier, number>> {
  ammonia?: number;
  nitrite?: number;
}

const KEYS = {
  nitrosomonas: ['surfaceNitrosomonas', 'mediaNitrosomonas'],
  comammox: ['surfaceComammox', 'mediaComammox'],
  nob: ['surfaceNob', 'mediaNob'],
} as const satisfies Record<Nitrifier, readonly string[]>;

/** A bare-bottomed tank with each kind at a share of what its glass and its media have room for, its toxins in ppm. */
function holding(state: SimulationState, { ammonia = 0, nitrite = 0, ...kinds }: Held): SimulationState {
  const rooms = [state.resources.surface, getFilterSurface(state.equipment.filter.type)].map((cm2) => cm2 * config.nitrogenCycle.bacteriaPerCm2);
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

  it('is not one whose colonies take more than is harmless to clear its load', () => {
    const fed = fedWith(5);
    const colonies = { comammox: 0.05, nob: 0.9 };
    expect(cycled(holding(empty, colonies))).toBe(true);
    expect(cycled(holding(fed, colonies))).toBe(false);
    expect(cycled(holding(fed, { comammox: 0.9, nob: 0.9 }))).toBe(true);
  });

  it('is a Nitrosomonas-led one only where its nitrite comes to rest under the line', () => {
    const nitriteAtRest = (state: SimulationState): number => {
      const { living, oxygen, transfers } = runHour(state, config);
      const load = transfers.reduce((sum, { resource, source, delta }) => (resource === 'ammonia' && source !== 'nitrogen-cycle-aob' ? sum + (delta as number) : sum), 0);
      let [ammonia, nitrite] = [0, 0];
      for (let hour = 0; hour < 24 * 120; hour++) {
        ammonia += load;
        const chain = nitrifyTank({ ...living, resources: { ...living.resources, ammonia, nitrite } }, config, oxygen);
        ammonia -= chain.ammoniaConsumed;
        nitrite += chain.nitriteProduced - chain.nitriteConsumed;
      }
      return getPpm(nitrite, living.resources.water);
    };
    const fouled = produce(empty, (draft) => void (draft.resources.waste = atRecipe(0.5, config)));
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
