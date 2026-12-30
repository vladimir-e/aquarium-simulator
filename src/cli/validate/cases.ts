import type { TunableConfig } from '../../simulation/config/index.js';
import type { PresetId } from '../../presets/authoring.js';
import { TABLE, labelOf, type Grade, type TableId } from '../scenarios/readings.js';
import { runScenario } from '../scenarios/run.js';
import { PRESET_SETUPS, type Setup } from '../scenarios/setups.js';
import { faultsIn } from './life.js';
import { STORIES, type Check, type Story } from './stories.js';

export const CHECK_INS = [15, 30, 90, 180, 300] as const;

/** The reds known and left standing, each with the question it leaves. */
const OPEN_READINGS: Partial<Record<PresetId, Partial<Record<TableId, string>>>> = {
  'aquascape-start': { cover: 'do carpets under CO₂ throw runners too fast, doubling over their floor between weekly thinnings?' },
};

/** A reading off green at a check-in. */
export interface Finding {
  reading: string;
  day: number;
  shown: string;
  grade: Exclude<Grade, 'G'>;
  open?: string;
}

export interface PresetOutcome {
  kind: 'preset';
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
export type Outcome = PresetOutcome | StoryOutcome;

function checkPreset(setup: Setup, config: TunableConfig): PresetOutcome {
  const result = runScenario(setup, { checkIns: CHECK_INS, config });
  const open = OPEN_READINGS[setup.name as PresetId] ?? {};
  const findings = TABLE.flatMap((reading) =>
    result.cells[reading.id].flatMap(({ value, grade }, i): Finding[] =>
      value === null || grade === null || grade === 'G'
        ? []
        : [{ reading: labelOf(reading), day: CHECK_INS[i]!, shown: value.toFixed(reading.digits), grade, ...(open[reading.id] !== undefined && { open: open[reading.id] }) }]
    )
  );
  const count = (i: number, grade: Grade): number => TABLE.filter(({ id }) => result.cells[id][i]!.grade === grade).length;
  return {
    kind: 'preset',
    id: setup.name,
    counts: CHECK_INS.map((_, i) => ({ G: count(i, 'G'), A: count(i, 'A'), R: count(i, 'R') })),
    findings,
    faults: faultsIn(setup.name, result),
  };
}

const CASES: ReadonlyMap<string, (config: TunableConfig) => Outcome> = new Map([
  ...PRESET_SETUPS.map((setup) => [setup.name, (config: TunableConfig): Outcome => checkPreset(setup, config)] as const),
  ...STORIES.map(({ tell, ...story }) => [story.id, (config: TunableConfig): Outcome => ({ kind: 'story', ...story, ...tell(config) })] as const),
]);

/** Every case by name: the presets, then the stories. */
export const CASE_IDS: readonly string[] = [...CASES.keys()];

export const runCase = (id: string, config: TunableConfig): Outcome => CASES.get(id)!(config);

/** What a case that should have held did not: any one fails the run. */
export function faultsOf(outcome: Outcome): string[] {
  const broken =
    outcome.kind === 'preset'
      ? outcome.findings
          .filter(({ grade, open }) => grade === 'R' && open === undefined)
          .map(({ reading, shown, day }) => `${outcome.id}: ${reading} red at ${shown} on day ${day}`)
      : outcome.open !== undefined
        ? []
        : outcome.checks.filter(({ holds }) => !holds).map(({ says, seen }) => `${outcome.id}: "${says}" is false (${seen})`);
  return [...broken, ...outcome.faults];
}
