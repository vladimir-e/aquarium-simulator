import type { TunableConfig } from '../../simulation/config/index.js';
import { READINGS } from '../../readings/index.js';
import { TABLE, labelOf, within, type Grade, type Range, type TableId } from '../scenarios/readings.js';
import { runScenario, type ScenarioResult } from '../scenarios/run.js';
import { PRESET_SETUPS, SCENARIO_SETUPS, type Setup } from '../scenarios/setups.js';
import { faultOf, type Check } from './check.js';
import { faultsIn } from './life.js';
import { STORIES, type Story } from './stories.js';

/** The days a tank is read on: a preset over most of a year, a scenario's own tank over the table's length. */
export const CHECK_INS = { preset: [15, 30, 90, 180, 300], scenario: [15, 30, 90] } as const satisfies Record<string, readonly number[]>;

/** A reading known to run off its band, in the terms the band is in: a share of its start where that is. */
interface OpenReading {
  asks: string;
  /** Where it reads at every check-in once the question is answered. */
  answered: Range;
  /** As far as it is let stray until then, at any check-in. */
  excused: Range;
}

export const OPEN_READINGS: Record<string, Partial<Record<TableId, OpenReading>>> = {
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
  'old-tank': {
    po4: {
      asks: 'does phosphate climb past 6 ppm in three months on a tenth changed a month, or does a real bed bind what ours leaves in the water?',
      answered: [0, 6],
      excused: [0, 10],
    },
  },
};

/** A reading off green at a check-in. */
export interface Finding {
  reading: string;
  day: number;
  shown: string;
  grade: Exclude<Grade, 'G'>;
  /** Held to its open question in place of its band. */
  open?: true;
}

export interface TankOutcome {
  kind: keyof typeof CHECK_INS;
  id: string;
  /** Readings by grade at each check-in. */
  counts: Record<Grade, number>[];
  findings: Finding[];
  /** The readings left open. */
  checks: Check[];
  faults: string[];
}

export interface StoryOutcome extends Pick<Story, 'id' | 'tells'> {
  kind: 'story';
  checks: Check[];
  faults: string[];
}

/** A case that threw, or ran out of time. */
export interface LostOutcome {
  kind: 'lost';
  id: string;
  faults: string[];
}

/** What came of a case, as plain data. */
export type Outcome = TankOutcome | StoryOutcome | LostOutcome;

const rangeText = ([lo, hi]: Range): string => (hi === Infinity ? `${lo} or more` : lo === 0 ? `${hi} or less` : `${lo} to ${hi}`);

function openChecks({ setup, opened, days, cells }: ScenarioResult, config: TunableConfig): Check[] {
  const open = OPEN_READINGS[setup.name] ?? {};
  return TABLE.flatMap((reading): Check[] => {
    const question = open[reading.id];
    if (question === undefined) return [];
    const { asks, answered, excused } = question;
    const start = reading.ofStart ? READINGS[reading.id].read(opened, config) : 1;
    const read = cells[reading.id].map(({ value }) => (value === null || start === null ? NaN : value / start));
    const unit = reading.ofStart ? ' of the start' : '';
    return [
      {
        says: `${labelOf(reading)} at ${rangeText(answered)}${unit}`,
        holds: read.every((value) => within(value, answered)),
        seen: read.map((value, i) => `d${days[i]!} ${value.toFixed(2)}`).join(', '),
        open: { asks, excuses: `${rangeText(excused)}${unit}`, within: read.every((value) => within(value, excused)) },
      },
    ];
  });
}

function checkTank(kind: TankOutcome['kind'], setup: Setup, config: TunableConfig): TankOutcome {
  const checkIns = CHECK_INS[kind];
  const result = runScenario(setup, { checkIns, config });
  const open = OPEN_READINGS[setup.name] ?? {};
  const findings = TABLE.flatMap((reading) =>
    result.cells[reading.id].flatMap(({ value, grade }, i): Finding[] =>
      value === null || grade === null || grade === 'G'
        ? []
        : [{ reading: labelOf(reading), day: checkIns[i]!, shown: value.toFixed(reading.digits), grade, ...(open[reading.id] && { open: true }) }]
    )
  );
  const count = (i: number, grade: Grade): number => TABLE.filter(({ id }) => result.cells[id][i]!.grade === grade).length;
  return {
    kind,
    id: setup.name,
    counts: checkIns.map((_, i) => ({ G: count(i, 'G'), A: count(i, 'A'), R: count(i, 'R') })),
    findings,
    checks: openChecks(result, config),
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

export const checksOf = (outcome: Outcome): readonly Check[] => (outcome.kind === 'lost' ? [] : outcome.checks);

/** What a case that should have held did not: any one fails the run. */
export function faultsOf(outcome: Outcome): string[] {
  const reds = outcome.kind === 'preset' || outcome.kind === 'scenario' ? outcome.findings.filter(({ grade, open }) => grade === 'R' && !open) : [];
  return [
    ...reds.map(({ reading, shown, day }) => `${outcome.id}: ${reading} red at ${shown} on day ${day}`),
    ...checksOf(outcome).flatMap((check) => {
      const fault = faultOf(check);
      return fault === undefined ? [] : [`${outcome.id}: ${fault}`];
    }),
    ...outcome.faults,
  ];
}
