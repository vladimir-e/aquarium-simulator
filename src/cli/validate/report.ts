import { CHECK_INS } from './cases.js';
import { checksOf, wrongInCase, type Finding, type Outcome, type StoryOutcome, type TankOutcome } from './outcome.js';

const isStory = (outcome: Outcome): outcome is StoryOutcome => outcome.kind === 'story';

/** One line a reading, its days off green along it. */
function findingLines(findings: readonly Finding[]): string[] {
  return [...new Set(findings.map(({ reading }) => reading))].map((reading) => {
    const own = findings.filter((finding) => finding.reading === reading);
    return `    ${reading.padEnd(14)} ${own.map(({ day, shown, grade }) => `d${day} ${shown} ${grade}`).join('   ')}${own.some(({ open }) => open === true) ? '   (open)' : ''}`;
  });
}

function renderTanks(title: string, kind: TankOutcome['kind'], outcomes: readonly TankOutcome[]): string {
  const width = Math.max(title.length, 2 + Math.max(...outcomes.map(({ id }) => id.length)));
  const header = `${title.padEnd(width + 2)}${CHECK_INS[kind].map((day) => `d${day}`.padEnd(12)).join('')}`;
  const rows = outcomes.flatMap(({ id, counts, findings }) => [
    `  ${id.padEnd(width)}${counts
      .map((count) => (['G', 'A', 'R'] as const).flatMap((grade) => (count[grade] > 0 ? [`${count[grade]}${grade}`] : [])).join(' ').padEnd(12))
      .join('')}`.trimEnd(),
    ...findingLines(findings),
  ]);
  return [header.trimEnd(), ...rows].join('\n');
}

function renderStories(outcomes: readonly StoryOutcome[]): string {
  const rows = outcomes.flatMap(({ tells, checks }) => [
    `  ${checks.every(({ holds }) => holds) ? 'TRUE ' : 'FALSE'}  ${tells}`,
    ...checks.map(({ says, holds, seen, open }) => `         ${holds ? 'yes' : 'NO '} ${says}: ${seen}${open === undefined ? '' : '   (open)'}`),
  ]);
  return ['Stories', ...rows].join('\n');
}

/** Every question left standing, and how far what raised it is excused. */
const openLines = (outcomes: readonly Outcome[]): string[] =>
  outcomes.flatMap((outcome) =>
    checksOf(outcome).flatMap(({ says, holds, seen, open }) =>
      open === undefined || holds || !open.within
        ? []
        : [`  ${outcome.id}: ${open.asks}`, `      not yet: ${says} (${seen})`, `      excused: ${open.excuses}`]
    )
  );

const section = (title: string, lines: readonly string[]): string[] => (lines.length === 0 ? [] : [[title, ...lines].join('\n')]);

export function renderReport(outcomes: readonly Outcome[]): string {
  const stories = outcomes.filter(isStory);
  const tanks = (title: string, kind: TankOutcome['kind']): string[] => {
    const own = outcomes.filter((outcome): outcome is TankOutcome => outcome.kind === kind);
    return own.length > 0 ? [renderTanks(title, kind, own)] : [];
  };
  return [
    ...tanks('Presets', 'preset'),
    ...tanks('Scenario tanks', 'scenario'),
    ...(stories.length > 0 ? [renderStories(stories)] : []),
    ...section('Open', openLines(outcomes)),
    ...section('Failed', outcomes.flatMap(wrongInCase).map((wrong) => `  ${wrong}`)),
  ].join('\n\n');
}
