import type { ReactElement } from 'react';
import type { MarkedHour, Stop } from '../lenses/record.js';

/** Where a tick falls on a clock, and the head and foot of what is drawn on it. */
interface Clock {
  x: (tick: number) => number;
  top: number;
  foot: number;
}

export const longestOf = (stops: readonly Stop[]): Stop | null => stops.reduce<Stop | null>((a, b) => (a && a.until - a.from >= b.until - b.from ? a : b), null);

/** The stretches the filter stood still in. */
export function Stopped({ stops, x, top, foot }: Clock & { stops: readonly Stop[] }): ReactElement {
  return (
    <>
      {stops.map(({ from, until }) => (
        <g key={from} className="stopped" data-stop>
          <rect x={x(from)} y={top} width={Math.max(1, x(until) - x(from))} height={foot - top} />
          <path d={`M${x(from)} ${top}V${foot}M${x(until)} ${top}V${foot}`} />
        </g>
      ))}
    </>
  );
}

/** What was done to the tank: a hand's as a line from head to foot, with a dot over it where it `isDotted`, and the keeper's as a tick down from `keeperAt`. */
export function Marked({ marks, x, top, foot, keeperAt, isDotted = false }: Clock & { marks: readonly MarkedHour[]; keeperAt: number; isDotted?: boolean }): ReactElement {
  return (
    <>
      {marks.map(({ tick, by, titles }) => (
        <g key={`${by} ${tick}`} className="deed" data-by={by}>
          <title>{titles.join(', ')}</title>
          <path d={by === 'hand' ? `M${x(tick)} ${top}V${foot}` : `M${x(tick)} ${keeperAt}v4`} />
          {by === 'hand' && isDotted && <circle cx={x(tick)} cy={top - 4} r="3.2" />}
        </g>
      ))}
    </>
  );
}
