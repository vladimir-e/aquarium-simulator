import type { TunableConfig } from '../../simulation/config/index.js';
import { READINGS } from '../../readings/index.js';
import { TABLE, banded, labelOf, shareOf, within, type Grade, type Range, type TableId } from '../scenarios/readings.js';
import type { ScenarioResult } from '../scenarios/run.js';
import { faultOf, type Check } from './check.js';
import { faultsIn } from './life.js';
import type { Story } from './telling.js';

/** A reading known to run off its band, in the terms the band is in: a share of its start where that is. */
export interface OpenReading {
  asks: string;
  /** Where it reads at every check-in once the question is answered. */
  answered: Range;
  /** As far as it is let stray until then, at any check-in. */
  excused: Range;
}

export type OpenReadings = Partial<Record<TableId, OpenReading>>;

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
  kind: 'preset' | 'scenario';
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

/** What a run is graded on. */
type TankRun = Pick<ScenarioResult, 'setup' | 'opened' | 'ended' | 'refusals' | 'days' | 'cells'>;

const rangeText = ([lo, hi]: Range): string => (hi === Infinity ? `${lo} or more` : lo === 0 ? `${hi} or less` : `${lo} to ${hi}`);

function openChecks({ opened, days, cells }: TankRun, open: OpenReadings, config: TunableConfig): Check[] {
  return TABLE.flatMap((reading): Check[] => {
    const question = open[reading.id];
    if (question === undefined) return [];
    const { asks, answered, excused } = question;
    const start = READINGS[reading.diedOf ?? reading.id].read(opened, config);
    const read = cells[reading.id].map(({ value }) => (value === null ? NaN : (banded(reading, value, start) ?? NaN)));
    const share = shareOf(reading);
    const told = (range: Range): string => (share === undefined ? rangeText(range) : `${rangeText(range)} ${share}`);
    return [
      {
        says: `${labelOf(reading)} at ${told(answered)}`,
        holds: read.every((value) => within(value, answered)),
        seen: read.map((value, i) => `d${days[i]!} ${value.toFixed(2)}`).join(', '),
        open: { asks, excuses: told(excused), within: read.every((value) => within(value, excused)) },
      },
    ];
  });
}

/** A tank's run graded, the readings left open held to their questions. */
export function tankOutcome(kind: TankOutcome['kind'], run: TankRun, open: OpenReadings, config: TunableConfig): TankOutcome {
  const { setup, days, cells } = run;
  const findings = TABLE.flatMap((reading) =>
    cells[reading.id].flatMap(({ value, grade }, i): Finding[] =>
      value === null || grade === null || grade === 'G'
        ? []
        : [{ reading: labelOf(reading), day: days[i]!, shown: value.toFixed(reading.digits), grade, ...(open[reading.id] && { open: true }) }]
    )
  );
  const count = (i: number, grade: Grade): number => TABLE.filter(({ id }) => cells[id][i]!.grade === grade).length;
  return {
    kind,
    id: setup.name,
    counts: days.map((_, i) => ({ G: count(i, 'G'), A: count(i, 'A'), R: count(i, 'R') })),
    findings,
    checks: openChecks(run, open, config),
    faults: faultsIn(setup.name, run),
  };
}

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
