import { CHECK_INS, faultsOf, type Finding, type Outcome, type PresetOutcome, type StoryOutcome } from './cases.js';

const isPreset = (outcome: Outcome): outcome is PresetOutcome => outcome.kind === 'preset';
const isStory = (outcome: Outcome): outcome is StoryOutcome => outcome.kind === 'story';

/** One line a reading, its days off green along it. */
function findingLines(findings: readonly Finding[]): string[] {
  return [...new Set(findings.map(({ reading }) => reading))].map((reading) => {
    const own = findings.filter((finding) => finding.reading === reading);
    return `    ${reading.padEnd(14)} ${own.map(({ day, shown, grade }) => `d${day} ${shown} ${grade}`).join('   ')}${own.some(({ open }) => open) ? '   (open)' : ''}`;
  });
}

function renderPresets(outcomes: readonly PresetOutcome[]): string {
  const width = 2 + Math.max(...outcomes.map(({ id }) => id.length));
  const header = `${'Presets'.padEnd(width + 2)}${CHECK_INS.map((day) => `d${day}`.padEnd(12)).join('')}`;
  const rows = outcomes.flatMap(({ id, counts, findings }) => [
    `  ${id.padEnd(width)}${counts
      .map((count) => (['G', 'A', 'R'] as const).flatMap((grade) => (count[grade] > 0 ? [`${count[grade]}${grade}`] : [])).join(' ').padEnd(12))
      .join('')}`.trimEnd(),
    ...findingLines(findings),
  ]);
  return [header.trimEnd(), ...rows].join('\n');
}

function renderStories(outcomes: readonly StoryOutcome[]): string {
  const rows = outcomes.flatMap(({ tells, checks, open }) => [
    `  ${checks.every(({ holds }) => holds) ? 'TRUE ' : 'FALSE'}  ${tells}${open === undefined ? '' : ' (open)'}`,
    ...checks.map(({ says, holds, seen }) => `         ${holds ? 'yes' : 'NO '} ${says}: ${seen}`),
  ]);
  return ['Stories', ...rows].join('\n');
}

/** Every question left standing, and every one that has answered itself. */
function openLines(outcomes: readonly Outcome[]): string[] {
  return outcomes.flatMap((outcome) => {
    if (isStory(outcome)) {
      if (outcome.open === undefined) return [];
      const told = outcome.checks.every(({ holds }) => holds);
      return [`  ${outcome.id}: ${told ? 'reads true now, so it can be held to it' : outcome.open}`];
    }
    const open = new Map(outcome.findings.flatMap(({ reading, open: question }) => (question === undefined ? [] : [[reading, question]])));
    return [...open].map(([reading, question]) => `  ${outcome.id}, ${reading}: ${question}`);
  });
}

const section = (title: string, lines: readonly string[]): string[] => (lines.length === 0 ? [] : [[title, ...lines].join('\n')]);

export function renderReport(outcomes: readonly Outcome[]): string {
  const [presets, stories] = [outcomes.filter(isPreset), outcomes.filter(isStory)];
  return [
    ...(presets.length > 0 ? [renderPresets(presets)] : []),
    ...(stories.length > 0 ? [renderStories(stories)] : []),
    ...section('Open', openLines(outcomes)),
    ...section('Failed', outcomes.flatMap(faultsOf).map((fault) => `  ${fault}`)),
  ].join('\n\n');
}
