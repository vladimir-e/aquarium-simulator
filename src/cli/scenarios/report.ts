import { TABLE, labelOf, unitOf, type Grade } from './readings.js';
import type { Cell, ScenarioResult, TraceRow } from './run.js';
import { headCount, type SimulationState } from '../../simulation/index.js';
import { LITERS_PER_GALLON, toFahrenheit } from '../units.js';

const ANSI: Record<Grade, string> = { G: '\x1b[32m', A: '\x1b[33m', R: '\x1b[31m' };
const RESET = '\x1b[0m';

function describe({ tick, tank, equipment, environment, plants, fish, colonies }: SimulationState): string {
  const { heater, filter, hardscape, light, co2Generator, autoDoser } = equipment;
  const age = Math.round(tick / 24);
  return [
    `${Math.round(tank.capacity / LITERS_PER_GALLON)} gal`,
    heater.enabled
      ? `${Math.round(toFahrenheit(heater.targetTemperature))}°F`
      : `unheated (${Math.round(toFahrenheit(environment.roomTemperature))}°F room)`,
    filter.enabled ? filter.type : 'no filter',
    `tap ${environment.tapKh} dKH ${environment.tapGh} dGH`,
    ...(hardscape.items.length === 0 ? [] : [hardscape.items.map(({ type }) => type.replaceAll('_', ' ')).join(', ')]),
    light.enabled ? `${Math.round(light.par)} PAR × ${light.schedule.duration}h` : 'no light',
    ...(co2Generator.enabled ? [`CO₂ ${co2Generator.bubbleRate} bps`] : []),
    ...(autoDoser.enabled ? [`doser ${autoDoser.doseAmountMl} ml/d`] : []),
    `${plants.length} plants`,
    `${fish.length} fish`,
    ...colonies.map((colony) => `${Math.round(headCount(colony))} ${colony.species.replaceAll('_', ' ')}`),
    age === 0 ? 'brand new' : `${age} days old`,
  ].join(' · ');
}

interface Text {
  text: string;
  grade?: Grade | null;
}

function cellText(cell: Cell, digits: number, color: boolean): Text {
  if (cell.value === null) return { text: '—' };
  const text = cell.value.toFixed(digits);
  if (cell.grade === null) return { text };
  return color ? { text, grade: cell.grade } : { text: `${text} ${cell.grade}` };
}

function grid(header: string[], rows: Text[][], leftAligned: number): string {
  const cells = [header.map((text) => ({ text })), ...rows];
  const widths = header.map((_, i) => Math.max(...cells.map((row) => row[i]!.text.length)));
  const line = (row: Text[]): string =>
    row
      .map(({ text, grade }, i) => {
        const padded = i < leftAligned ? text.padEnd(widths[i]!) : text.padStart(widths[i]!);
        return grade ? `${ANSI[grade]}${padded}${RESET}` : padded;
      })
      .join('  ')
      .trimEnd();
  return cells.map(line).join('\n');
}

export function renderTable(result: ScenarioResult, { color, label }: { color: boolean; label: string }): string {
  const header = ['reading', 'unit', ...result.days.map((d) => `d${d}`)];
  const rows = TABLE.filter((r) => !r.sparse || result.cells[r.id].some(({ value }) => value !== null)).map((r) => [
    { text: labelOf(r) },
    { text: unitOf(r) },
    ...result.cells[r.id].map((cell) => cellText(cell, r.digits, color)),
  ]);
  const alive = [...result.alive].map(([species, counts]) => `${species.replaceAll('_', ' ')} ${counts.join('/')}`);
  return [
    `${label} — ${result.setup.about}`,
    describe(result.opened),
    '',
    grid(header, rows, 2),
    ...(alive.length === 0 ? [] : [`alive ${result.days.map((d) => `d${d}`).join('/')}: ${alive.join(' · ')}`]),
  ].join('\n');
}

export function renderHourly(trace: TraceRow[], day: number): string {
  const header = ['hour', 'PAR', '°F', 'O₂', 'CO₂', 'pH'];
  const rows = trace.map((t) =>
    [
      String(t.hour).padStart(2, '0'),
      t.par.toFixed(0),
      t.tempF.toFixed(1),
      t.o2?.toFixed(2) ?? '—',
      t.co2?.toFixed(2) ?? '—',
      t.ph?.toFixed(2) ?? '—',
    ].map((text) => ({ text }))
  );
  return [`hourly, day ${day}`, grid(header, rows, 1)].join('\n');
}

/** Leads the key a species' count alive sits under, beside the readings. */
export const ALIVE = 'alive.';

/** One line per reading and species, so a before/after diff reads reading by reading. */
export function toJson(results: { label: string; result: ScenarioResult }[]): string {
  const setups = results.map(({ label, result }) => {
    const readings = TABLE.map((r) => {
      const byDay = Object.fromEntries(
        result.days.map((d, i) => {
          const cell = result.cells[r.id][i]!;
          return [`d${d}`, cell.grade === null ? cell.value : [cell.value, cell.grade]];
        })
      );
      return `    ${JSON.stringify(r.id)}: ${JSON.stringify(byDay)}`;
    });
    const alive = [...result.alive].map(([species, counts]) => {
      const byDay = Object.fromEntries(result.days.map((d, i) => [`d${d}`, counts[i]]));
      return `    ${JSON.stringify(ALIVE + species)}: ${JSON.stringify(byDay)}`;
    });
    return `  ${JSON.stringify(label)}: {\n${[...readings, ...alive].join(',\n')}\n  }`;
  });
  return `{\n${setups.join(',\n')}\n}\n`;
}
