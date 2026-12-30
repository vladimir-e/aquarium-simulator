import type { TunableConfig } from '../../simulation/config/index.js';
import { runScenario } from '../scenarios/run.js';
import { PRESET_SETUPS, SCENARIO_SETUPS, type Setup } from '../scenarios/setups.js';
import { tankOutcome, type OpenReadings, type Outcome, type TankOutcome } from './outcome.js';
import { STORIES } from './stories.js';

/** The days a tank is read on: a preset over most of a year, a scenario's own tank over the table's length. */
export const CHECK_INS = { preset: [15, 30, 90, 180, 300], scenario: [15, 30, 90] } as const satisfies Record<TankOutcome['kind'], readonly number[]>;

/** The readings known to run off their bands, by tank. */
export const OPEN_READINGS: Record<string, OpenReadings> = {
  'aquascape-start': {
    cover: {
      asks: 'do carpets under CO₂ throw runners too fast, doubling over their floor between weekly thinnings?',
      answered: [0.3, 1.5],
      excused: [0.3, 2.5],
    },
  },
  'high-tech': {
    plants: {
      asks: 'does a carpet tank lose half its plants in its first month under weekly thinning?',
      answered: [0.6, Infinity],
      excused: [0.4, Infinity],
    },
    cover: {
      asks: 'does a carpet six months old still double over its floor in the week between thinnings?',
      answered: [0.3, 1.5],
      excused: [0.3, 2.5],
    },
  },
  'shrimp-fish': {
    cherry_shrimp_mass: {
      asks: 'do six neon tetras hold a cherry shrimp colony down by eating its young, and how far: ours leave it, ten months on, some two fifths of what it grows to without them?',
      answered: [0.01, 1],
      excused: [0.01, 1.1],
    },
  },
  'old-tank': {
    po4: {
      asks: 'does phosphate climb past 6 ppm in three months on a tenth changed a month, or does a real bed bind what ours leaves in the water?',
      answered: [0, 6],
      excused: [0, 10],
    },
  },
};

type Case = (config: TunableConfig) => Outcome;

const tankCases = (kind: TankOutcome['kind'], setups: readonly Setup[]): [string, Case][] =>
  setups.map((setup) => [
    setup.name,
    (config): Outcome => tankOutcome(kind, runScenario(setup, { checkIns: CHECK_INS[kind], config }), OPEN_READINGS[setup.name] ?? {}, config),
  ]);

const CASES: ReadonlyMap<string, Case> = new Map([
  ...tankCases('preset', PRESET_SETUPS),
  ...STORIES.map(({ tell, ...story }): [string, Case] => [story.id, (config): Outcome => ({ kind: 'story', ...story, ...tell(config) })]),
  ...tankCases('scenario', SCENARIO_SETUPS),
]);

/** Every case by name: the presets, the stories, then the scenarios' own tanks. */
export const CASE_IDS: readonly string[] = [...CASES.keys()];

/** What came of a case, lost where it threw. */
export function runCase(id: string, config: TunableConfig, cases = CASES): Outcome {
  try {
    return cases.get(id)!(config);
  } catch (error) {
    return { kind: 'lost', id, faults: [`${id}: threw ${String(error)}`] };
  }
}
