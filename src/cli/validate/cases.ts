import type { TunableConfig } from '../../simulation/config/index.js';
import { TABLE, labelOf, type Grade, type TableId } from '../scenarios/readings.js';
import { runScenario } from '../scenarios/run.js';
import { PRESET_SETUPS, SCENARIO_SETUPS, type Setup } from '../scenarios/setups.js';
import { faultsIn } from './life.js';
import { STORIES, type Check, type Story } from './stories.js';

/** The days a tank is read on: a preset over most of a year, a scenario's own tank over the table's length. */
export const CHECK_INS = { preset: [15, 30, 90, 180, 300], scenario: [15, 30, 90] } as const satisfies Record<string, readonly number[]>;

/** The reds known and left standing, each with the question it leaves. */
const OPEN_READINGS: Record<string, Partial<Record<TableId, string>>> = {
  'aquascape-start': { cover: 'do carpets under CO₂ throw runners too fast, doubling over their floor between weekly thinnings?' },
  'old-tank': { po4: 'does phosphate stand past 8 ppm on a tenth changed a month, or does a real bed bind what ours leaves in the water?' },
};

/** A reading off green at a check-in. */
export interface Finding {
  reading: string;
  day: number;
  shown: string;
  grade: Exclude<Grade, 'G'>;
  open?: string;
}

export interface TankOutcome {
  kind: keyof typeof CHECK_INS;
  id: string;
  /** Readings by grade at each check-in. */
  counts: Record<Grade, number>[];
  findings: Finding[];
  faults: string[];
}

export interface StoryOutcome extends Pick<Story, 'id' | 'tells' | 'open'> {
  kind: 'story';
  checks: Check[];
  faults: string[];
}

/** What came of a case, as plain data. */
export type Outcome = TankOutcome | StoryOutcome;

function checkTank(kind: TankOutcome['kind'], setup: Setup, config: TunableConfig): TankOutcome {
  const checkIns = CHECK_INS[kind];
  const result = runScenario(setup, { checkIns, config });
  const open = OPEN_READINGS[setup.name] ?? {};
  const findings = TABLE.flatMap((reading) =>
    result.cells[reading.id].flatMap(({ value, grade }, i): Finding[] =>
      value === null || grade === null || grade === 'G'
        ? []
        : [{ reading: labelOf(reading), day: checkIns[i]!, shown: value.toFixed(reading.digits), grade, ...(open[reading.id] !== undefined && { open: open[reading.id] }) }]
    )
  );
  const count = (i: number, grade: Grade): number => TABLE.filter(({ id }) => result.cells[id][i]!.grade === grade).length;
  return {
    kind,
    id: setup.name,
    counts: checkIns.map((_, i) => ({ G: count(i, 'G'), A: count(i, 'A'), R: count(i, 'R') })),
    findings,
    faults: faultsIn(setup.name, result),
  };
}

const tankCases = (kind: TankOutcome['kind'], setups: readonly Setup[]): [string, (config: TunableConfig) => Outcome][] =>
  setups.map((setup) => [setup.name, (config): Outcome => checkTank(kind, setup, config)]);

const CASES: ReadonlyMap<string, (config: TunableConfig) => Outcome> = new Map([
  ...tankCases('preset', PRESET_SETUPS),
  ...STORIES.map(({ tell, ...story }) => [story.id, (config: TunableConfig): Outcome => ({ kind: 'story', ...story, ...tell(config) })] as const),
  ...tankCases('scenario', SCENARIO_SETUPS),
]);

/** Every case by name: the presets, the stories, then the scenarios' own tanks. */
export const CASE_IDS: readonly string[] = [...CASES.keys()];

export const runCase = (id: string, config: TunableConfig): Outcome => CASES.get(id)!(config);

/** What a case that should have held did not: any one fails the run. */
export function faultsOf(outcome: Outcome): string[] {
  const broken =
    outcome.kind !== 'story'
      ? outcome.findings
          .filter(({ grade, open }) => grade === 'R' && open === undefined)
          .map(({ reading, shown, day }) => `${outcome.id}: ${reading} red at ${shown} on day ${day}`)
      : outcome.open !== undefined
        ? []
        : outcome.checks.filter(({ holds }) => !holds).map(({ says, seen }) => `${outcome.id}: "${says}" is false (${seen})`);
  return [...broken, ...outcome.faults];
}
