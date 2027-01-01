import { runScenario } from '../scenarios/run.js';
import { PRESET_SETUPS, SCENARIO_SETUPS, type Setup } from '../scenarios/setups.js';
import { tankOutcome, type OpenReadings, type Outcome, type TankOutcome } from './outcome.js';
import { STORIES } from './stories.js';

/** The days a tank is read on: a preset over most of a year, a scenario's own tank over the table's length. */
export const CHECK_INS = { preset: [15, 30, 90, 180, 300], scenario: [15, 30, 90] } as const satisfies Record<TankOutcome['kind'], readonly number[]>;

/** The readings known to run off their bands, by tank. */
export const OPEN_READINGS: Record<string, OpenReadings> = {};

type Case = () => Outcome;

const tankCases = (kind: TankOutcome['kind'], setups: readonly Setup[]): [string, Case][] =>
  setups.map((setup) => [
    setup.name,
    (): Outcome => tankOutcome(kind, runScenario(setup, { checkIns: CHECK_INS[kind] }), OPEN_READINGS[setup.name] ?? {}),
  ]);

const CASES: ReadonlyMap<string, Case> = new Map([
  ...tankCases('preset', PRESET_SETUPS),
  ...STORIES.map(({ tell, ...story }): [string, Case] => [story.id, (): Outcome => ({ kind: 'story', ...story, ...tell() })]),
  ...tankCases('scenario', SCENARIO_SETUPS),
]);

/** Every case by name: the presets, the stories, then the scenarios' own tanks. */
export const CASE_IDS: readonly string[] = [...CASES.keys()];

/** What came of a case, lost where it threw. */
export function runCase(id: string, cases = CASES): Outcome {
  try {
    return cases.get(id)!();
  } catch (error) {
    return { kind: 'lost', id, faults: [`${id}: threw ${String(error)}`] };
  }
}
