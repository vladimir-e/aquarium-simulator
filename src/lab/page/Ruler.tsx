import type { ReactElement } from 'react';
import { RANGES, isOut, severityOf, type Edges } from '../bands/bands.js';
import { GAUGES, say, sayEdge, type GaugeId } from '../bands/gauges.js';
import { drawingOf, isAnimal, type AnimalSpecies } from '../draw/catalogue.js';
import { capital } from '../figures.js';
import { measureOf } from '../lenses/picture.js';
import type { LabTank } from '../terms.js';

const WIDTH = 200;
const TRACK = 9;
const APART = 26;

/** A figure on its band: what is safe, what is worth watching and what is dangerous, and where it stands and has stood. */
export function Ruler({ gauge, value, edges, ranged }: { gauge: GaugeId; value: number; edges: Edges; ranged: readonly [least: number, most: number] | null }): ReactElement | null {
  const measure = measureOf(gauge, edges);
  if (!measure) return null;
  const x = (at: number): number => Math.max(0, Math.min(1, measure(at))) * WIDTH;
  const { low, high } = edges[gauge] ?? {};
  const severity = severityOf(gauge, value, edges);
  const [safe, until] = [low ? x(low.watch) : 0, high ? x(high.watch) : WIDTH];
  const zones = [
    { is: 'alert', from: 0, to: low ? x(low.alert) : 0 },
    { is: 'watch', from: low ? x(low.alert) : 0, to: safe },
    { is: 'safe', from: safe, to: until },
    { is: 'watch', from: until, to: high ? x(high.alert) : WIDTH },
    { is: 'alert', from: high ? x(high.alert) : WIDTH, to: WIDTH },
  ].filter(({ from, to }) => to - from > 0.5);
  const marks = [low?.watch, high?.watch, low?.alert, high?.alert].filter((edge) => edge !== undefined).filter((edge) => x(edge) > 1);
  const told = marks.filter((edge, i) => marks.slice(0, i).every((other) => Math.abs(x(other) - x(edge)) >= APART));
  const at = Math.max(6, Math.min(WIDTH - 6, x(value)));
  return (
    <svg className="ruler" width={WIDTH} height="36" role="img" aria-label={`${GAUGES[gauge].name} on its band`}>
      {zones.map(({ is, from, to }) => (
        <rect key={`${is} ${from}`} data-zone={is} x={from} y={TRACK - 3.5} width={to - from} height="7" />
      ))}
      {ranged && <path className="ranged" d={`M${x(ranged[0])} ${TRACK}H${Math.max(x(ranged[0]) + 1, x(ranged[1]))}`} />}
      <circle cx={at} cy={TRACK} r="6" data-out={isOut(severity) || undefined} />
      {told.map((edge) => (
        <text key={edge} x={Math.max(0, Math.min(WIDTH, x(edge)))} y="31" textAnchor={x(edge) > WIDTH - 12 ? 'end' : x(edge) < 12 ? 'start' : 'middle'}>
          {sayEdge(gauge, edge)}
        </text>
      ))}
    </svg>
  );
}

const [NAMES, BARS] = [132, 250];

/** Who lives here on one scale, each with the range it is kept in, and the water across them all. */
export function Kinds({ gauge, value, state }: { gauge: keyof typeof RANGES; value: number; state: LabTank['state'] }): ReactElement | null {
  const kinds = [...new Set([...state.fish, ...state.colonies].map(({ species }) => species))].filter((species): species is AnimalSpecies => isAnimal(species));
  if (kinds.length === 0) return null;
  const ranges = kinds.map((species) => ({ species, range: RANGES[gauge](species) }));
  const all = [value, ...ranges.flatMap(({ range }) => range)];
  const [least, most] = [Math.min(...all), Math.max(...all)];
  const x = (at: number): number => NAMES + ((at - least) / (most - least)) * BARS;
  const height = ranges.length * 23 + 4;
  return (
    <div className="kinds">
      <h3>What each can live in</h3>
      <svg width={NAMES + BARS + 96} height={height} role="img" aria-label="The range each species is kept in">
        {ranges.map(({ species, range: [low, high] }, i) => {
          const y = 12 + i * 23;
          const isPast = value < low || value > high;
          return (
            <g key={species}>
              <text className="kind" y={y + 5}>
                {capital(drawingOf(species).many)}
              </text>
              <path d={`M${NAMES + 3} ${y}H${NAMES + BARS - 3}`} className="scale" />
              <path d={`M${x(low) + 3} ${y}H${x(high) - 3}`} className="range" />
              <text x={NAMES + BARS + 14} y={y + 4.5} data-out={isPast || undefined}>
                {sayEdge(gauge, low)} to {sayEdge(gauge, high)}
              </text>
            </g>
          );
        })}
        <path className="water" d={`M${x(value)} 0V${height}`}>
          <title>{say(gauge, value)}</title>
        </path>
      </svg>
    </div>
  );
}
