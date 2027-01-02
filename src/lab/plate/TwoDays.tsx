import type { ReactElement } from 'react';
import type { Edges } from '../bands/bands.js';
import { GAUGES, say, sayEdge, sayEdgeWithUnit, type GaugeId } from '../bands/gauges.js';
import { HOURS_AHEAD } from '../hands/forecast.js';
import { hourName } from '../figures.js';

const LEFT = 42;
const TOP = 10;

type Series = readonly (number | null)[];

interface Axis {
  low: number;
  high: number;
  /** The ends of the band there is room for. */
  edges: number[];
}

/** How many times what is drawn an axis may run to for the end of the band to be on it. */
const REACHES = 2;

/** The figures an axis runs between: from nothing, unless they all stand far from it, and as far as the end of the band where that is near. */
function axisOf(id: GaugeId, all: number[], ends: number[]): Axis {
  const [least, most] = [Math.min(...all), Math.max(...all)];
  const step = 4 * 10 ** -GAUGES[id].digits;
  const span = Math.max(most - least, step);
  const isFromNothing = least >= 0 && least < span * 1.5;
  const near = ends.filter((end) => (isFromNothing ? end <= Math.max(most, step) * REACHES : end > least - span * REACHES && end < most + span * REACHES));
  const [foot, head] = [Math.min(least, ...near), Math.max(most, ...near)];
  if (isFromNothing) return { low: 0, high: Math.max(head * 1.15, step), edges: near };
  return { low: foot - (head - foot || step) * 0.2, high: head + (head - foot || step) * 0.2, edges: near };
}

export function TwoDays({ gauge, left, done, doing, edges, fromHour, width, height }: { gauge: GaugeId; left: Series | null; done: Series | null; doing: string; edges: Edges; fromHour: number; width: number; height: number }): ReactElement {
  const bottom = height - 24;
  const values = [...(left ?? []), ...(done ?? [])].filter((value): value is number => value !== null);
  if (values.length === 0) return <svg width={width} height={height} aria-hidden="true" />;
  const { low: least, high: most } = edges[gauge] ?? {};
  const [from, to] = [least?.watch, most?.watch];
  const { low, high, edges: ends } = axisOf(gauge, values, [from, to].filter((end) => end !== undefined));
  const isFar = !ends.includes(to ?? NaN) && !ends.includes(from ?? NaN);
  const marks = [...ends, ...(low === 0 ? [0] : []), ...(ends.length === 0 || (low !== 0 && ends.length < 2) ? [Math.max(...values)] : [])];
  const x = (hour: number): number => LEFT + (hour / HOURS_AHEAD) * (width - LEFT - 6);
  const y = (value: number): number => bottom - ((value - low) / (high - low)) * (bottom - TOP);
  const clamp = (value: number): number => Math.max(TOP, Math.min(bottom, y(value)));
  const line = (series: Series): string => {
    let pen = 'M';
    return series
      .map((value, hour) => {
        if (value === null) {
          pen = 'M';
          return '';
        }
        const to = `${pen}${x(hour).toFixed(1)} ${y(value).toFixed(1)}`;
        pen = 'L';
        return to;
      })
      .join('');
  };
  const safe = [to === undefined ? TOP : clamp(to), from === undefined ? bottom : clamp(from)] as const;

  const apart = (hour: number): number => Math.abs((left?.[hour] ?? 0) - (done?.[hour] ?? 0));
  let widest = 4;
  for (let hour = 5; hour <= 34; hour++) if (apart(hour) > apart(widest)) widest = hour;
  const [a, b] = [left?.[widest] ?? null, done?.[widest] ?? null];
  const labelled = a !== null && b !== null && apart(widest) >= 10 ** -GAUGES[gauge].digits && Math.abs(y(a) - y(b)) > 7;
  const beside = (value: number, isUpper: boolean): number => Math.max(TOP + 10, Math.min(bottom - 4, y(value) + (isUpper ? -8 : 17)));
  const shift = widest > 28 ? 'end' : 'start';

  return (
    <svg width={width} height={height} role="img" aria-label={`${GAUGES[gauge].name} over the next two days`}>
      {(least || most) && <rect x={LEFT} y={safe[0]} width={width - LEFT - 6} height={Math.max(0, safe[1] - safe[0])} fill="var(--band)" />}
      <path d={`M${LEFT} ${bottom}H${width - 6}`} stroke="var(--hairline)" />
      {marks.filter((value, i) => marks.findIndex((other) => Math.abs(y(other) - y(value)) < 14) === i).map((value) => (
        <text key={value} className="axis" x={LEFT - 7} y={y(value) + 4} textAnchor="end">
          {value === 0 ? 0 : ends.includes(value) ? sayEdge(gauge, value) : say(gauge, value)}
        </text>
      ))}
      {isFar && (from ?? to) !== undefined && (
        <text className="axis" x={width - 12} y={TOP + 15} textAnchor="end">
          {to !== undefined ? `safe up to ${sayEdgeWithUnit(gauge, to)}` : `safe down to ${sayEdgeWithUnit(gauge, from!)}`}
        </text>
      )}
      {[0, 12, 24, 36, 48].map((hour) => (
        <text key={hour} className="axis" x={x(hour)} y={height - 6} textAnchor={hour === 0 ? 'start' : hour === 48 ? 'end' : 'middle'}>
          {hour === 0 ? 'now' : hourName((fromHour + hour) % 24)}
        </text>
      ))}
      {left && <path d={line(left)} fill="none" stroke="#8c9ba3" strokeWidth="2" strokeLinejoin="round" />}
      {done && <path d={line(done)} fill="none" stroke="var(--alcian)" strokeWidth="2.6" strokeLinejoin="round" />}
      {labelled && (
        <>
          <text className="curve" x={x(widest)} y={beside(a, a > b)} textAnchor={shift} fill="var(--ink-3)">
            leave it
          </text>
          <text className="curve" x={x(widest)} y={beside(b, b > a)} textAnchor={shift} fill="var(--alcian)">
            {doing}
          </text>
        </>
      )}
    </svg>
  );
}
