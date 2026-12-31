import type { ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { isOut } from '../bands/bands.js';
import { GAUGES, gaugeOf, sayEdge } from '../bands/gauges.js';
import { DAY } from '../figures.js';
import { dayOf } from '../../keeper/index.js';
import { courseFor, filterStops, marksOf } from '../lenses/record.js';
import { standingOf } from '../lenses/standing.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import { sayFigure, type Balance, type Part } from './balance.js';
import { Strip, levelIn } from './Strip.js';

const HOURS = RECORDED_DAYS * DAY;

/** What a filter that stood still and a hand laid on the tank leave on the days, from top to foot. */
function Happened({ tank, hour, across, top, foot }: { tank: LabTank; hour: number; across: number; top: number; foot: number }): ReactElement {
  const x = (tick: number): number => across + (tick - tank.state.tick) * hour;
  const stops = filterStops(tank);
  const longest = stops.reduce<(typeof stops)[number] | null>((a, b) => (a && a.until - a.from >= b.until - b.from ? a : b), null);
  return (
    <>
      {stops.map(({ from, until }) => (
        <g key={from} className="stopped" data-stop>
          <rect x={x(from)} y={top} width={Math.max(1, x(until) - x(from))} height={foot - top} />
          <path d={`M${x(from)} ${top}V${foot}M${x(until)} ${top}V${foot}`} />
        </g>
      ))}
      {longest && (
        <text className="stop" x={Math.max(across - HOURS * hour + 26, Math.min(across - 26, (x(longest.from) + x(longest.until)) / 2))} y={top + 12} textAnchor="middle">
          filter off
        </text>
      )}
      {marksOf(tank).map(({ tick, by, titles }) => (
        <g key={`${by} ${tick}`} className="deed" data-by={by}>
          <title>{titles.join(', ')}</title>
          {by === 'hand' ? (
            <>
              <path d={`M${x(tick)} ${top}V${foot}`} />
              <circle cx={x(tick)} cy={top} r="3.2" />
            </>
          ) : (
            <path d={`M${x(tick)} ${foot}v5`} />
          )}
        </g>
      ))}
    </>
  );
}

const PLAIN = { width: 456, height: 104, foot: 24 } as const;

/** Thirty days of a reading that keeps no stock. */
export function PlainFigure({ reading, tank }: { reading: ReadingId; tank: LabTank }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const course = courseFor(gauge, tank);
  if (!course) return null;
  const hour = PLAIN.width / HOURS;
  return (
    <svg className="figure-days" width={PLAIN.width} height={PLAIN.height + PLAIN.foot} role="img" aria-label={`${GAUGES[gauge].name}, the last thirty days`}>
      <Strip course={course} tick={tank.state.tick} height={PLAIN.height} hour={hour} across={PLAIN.width} />
      <Happened tank={tank} hour={hour} across={PLAIN.width} top={0} foot={PLAIN.height} />
      <text y={PLAIN.height + 19}>30 days ago</text>
      <text x={PLAIN.width} y={PLAIN.height + 19} textAnchor="end">
        now
      </text>
    </svg>
  );
}

const WIDTH = 752;
const [LEFT, RIGHT] = [106, 186];
const DAYS_WIDE = WIDTH - LEFT - RIGHT;
const NOW = LEFT + DAYS_WIDE;
const TOP = 2;
/** The line what feeds stands on and what drains hangs from, and the room on either side of it. */
const ZERO = 105;
const ROOM = 80;
const [LEFT_TOP, LEFT_HIGH] = [206, 86];
const FOOT = LEFT_TOP + LEFT_HIGH;
export const BALANCE_HEIGHT = FOOT + 24;

const TONES = {
  feeds: ['#75858e', '#94a3ab', '#b0bcc2', '#c8d1d6', '#dbe1e4'],
  drains: ['#0b76a3', '#3f95b8', '#76b4cd', '#a6cfdf', '#cbe2eb'],
} as const;

/** Each part of a side stacked on the one before it, the largest against the line. */
function Stacked({ parts, side, spans, x, scale }: { parts: Part[]; side: 'feeds' | 'drains'; spans: Balance['spans']; x: (tick: number) => number; scale: number }): ReactElement {
  const stood = spans.map(() => 0);
  return (
    <g data-side={side}>
      {parts.map(({ name, days }, i) => {
        const d = days
          .map((amount, day) => {
            const height = amount * scale;
            const from = stood[day]!;
            stood[day] = from + height;
            if (height < 0.05) return '';
            const { from: began, until } = spans[day]!;
            const [left, right] = [Math.max(LEFT, x(began)) + 0.5, x(until) - 0.5];
            const top = side === 'feeds' ? ZERO - from - height : ZERO + from;
            return `M${left.toFixed(1)} ${top.toFixed(1)}h${Math.max(1, right - left).toFixed(1)}v${height.toFixed(1)}h${(-Math.max(1, right - left)).toFixed(1)}z`;
          })
          .join('');
        return <path key={name} d={d} fill={TONES[side][i]} />;
      })}
    </g>
  );
}

function Named({ parts, side }: { parts: Part[]; side: 'feeds' | 'drains' }): ReactElement {
  return (
    <>
      {parts.map(({ name, mean }, i) => {
        const y = side === 'feeds' ? ZERO - 9 - i * 16 : ZERO + 18 + i * 16;
        return (
          <g key={name} className="part">
            <rect x={NOW + 12} y={y - 9} width="9" height="9" rx="2" fill={TONES[side][i]} />
            <text x={NOW + 27} y={y}>
              {name}
            </text>
            <text className="sum" x={WIDTH} y={y} textAnchor="end">
              {sayFigure(mean)}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** What feeds a stock over the line, what drains it under, and what is left of it beneath, on one clock. */
export function BalanceFigure({ reading, tank, balance }: { reading: ReadingId; tank: LabTank; balance: Balance }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const course = courseFor(gauge, tank);
  if (!course) return null;
  const { feeds, drains, spans, unit } = balance;
  const { tick } = tank.state;
  const hour = DAYS_WIDE / HOURS;
  const x = (at: number): number => NOW + (at - tick) * hour;
  const most = Math.max(1e-12, ...[feeds, drains].flatMap((parts) => spans.map((_, day) => parts.reduce((sum, { days }) => sum + days[day]!, 0))));
  const scale = ROOM / most;
  const y = levelIn(course, LEFT_HIGH);
  const { low, high } = standingOf(tank).edges[gauge] ?? {};
  const edges = ([[low?.watch, 'watch'], [low?.alert, 'alert'], [high?.watch, 'watch'], [high?.alert, 'alert']] as const).flatMap(([value, name]) =>
    value !== undefined && y(value) >= 0 && y(value) <= LEFT_HIGH ? [{ value, name, at: LEFT_TOP + y(value) }] : []
  );
  const told = edges.filter(({ at, value }, i) => at < FOOT - 16 && edges.findIndex((other) => Math.abs(other.at - at) < 14 || other.value === value) === i);
  const now = Math.max(LEFT_TOP + 12, Math.min(FOOT, LEFT_TOP + y(course.points.at(-1)!.at(-1)!.value) + 5));
  return (
    <svg className="figure-days" width={WIDTH} height={BALANCE_HEIGHT} role="img" aria-label={`${GAUGES[gauge].name}: what fed it, what drained it and what was left, over the last thirty days`}>
      <Stacked parts={feeds} side="feeds" {...{ spans, x, scale }} />
      <Stacked parts={drains} side="drains" {...{ spans, x, scale }} />
      <g transform={`translate(0 ${LEFT_TOP})`}>
        <Strip course={course} tick={tick} height={LEFT_HIGH} hour={hour} across={NOW} />
      </g>
      {edges.map(({ value, name, at }) => (
        <path key={`${name} ${value}`} className="edge" data-edge={name} d={`M${LEFT} ${at}H${NOW}`} />
      ))}
      <path className="base" d={`M${LEFT} ${FOOT}H${NOW}`} />
      <Happened tank={tank} hour={hour} across={NOW} top={TOP} foot={FOOT} />
      <path className="zero" d={`M${LEFT} ${ZERO}H${NOW}`} />

      <text className="head" x={LEFT - 10} y={ZERO - 24} textAnchor="end">
        What feeds it
      </text>
      <text x={LEFT - 10} y={ZERO - 8} textAnchor="end">
        {unit} a day
      </text>
      <text className="head" x={LEFT - 10} y={ZERO + 20} textAnchor="end">
        What drains it
      </text>
      <text className="head" x={LEFT - 10} y={FOOT - 1} textAnchor="end">
        What is left
      </text>
      {told.map(({ value, name, at }) => (
        <text key={value} x={LEFT - 10} y={at + 4} textAnchor="end">
          {sayEdge(gauge, value)} {name}
        </text>
      ))}
      <text x={WIDTH} y={TOP + 9} textAnchor="end">
        on an average day
      </text>
      <Named parts={feeds} side="feeds" />
      <Named parts={drains} side="drains" />
      <circle className="now" data-out={isOut(course.severity) || undefined} cx={NOW} cy={now - 5} r="4.5" />
      <text className="stands" data-out={isOut(course.severity) || undefined} x={NOW + 12} y={now}>
        {course.value} now
      </text>
      {[30, 20, 10].map((ago) => (
        <text key={ago} x={x(tick - ago * DAY)} y={BALANCE_HEIGHT - 4} textAnchor={ago === 30 ? 'start' : 'middle'}>
          {tick >= ago * DAY ? `day ${dayOf(tick - ago * DAY)}` : ''}
        </text>
      ))}
      <text x={NOW} y={BALANCE_HEIGHT - 4} textAnchor="end">
        now
      </text>
    </svg>
  );
}
