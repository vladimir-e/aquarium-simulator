import type { ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { isOut } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayEdge, sayWithUnit } from '../bands/gauges.js';
import { DAY, uncapital } from '../figures.js';
import { dayOf } from '../../keeper/index.js';
import { courseFor, filterStops, marksOf, type Course } from '../lenses/record.js';
import { standingOf } from '../lenses/standing.js';
import { MOVED_DAYS, RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import { sayFigure, type Balance, type Part, type Side } from './balance.js';
import { Strip, levelIn } from './Strip.js';

/** What a filter that stood still and a hand laid on the tank leave on some days, from top to foot. */
function Happened({ tank, days, hour, across, top, foot, isTold = false }: { tank: LabTank; days: number; hour: number; across: number; top: number; foot: number; isTold?: boolean }): ReactElement {
  const x = (tick: number): number => across + (tick - tank.state.tick) * hour;
  const [stops, marks] = [filterStops(tank, days), marksOf(tank, days)];
  const longest = stops.reduce<(typeof stops)[number] | null>((a, b) => (a && a.until - a.from >= b.until - b.from ? a : b), null);
  const last = marks.filter(({ by }) => by === 'hand').at(-1);
  const isLate = last !== undefined && x(last.tick) > across - (days * DAY * hour) / 2;
  return (
    <>
      {stops.map(({ from, until }) => (
        <g key={from} className="stopped" data-stop>
          <rect x={x(from)} y={top} width={Math.max(1, x(until) - x(from))} height={foot - top} />
          <path d={`M${x(from)} ${top}V${foot}M${x(until)} ${top}V${foot}`} />
        </g>
      ))}
      {longest && (
        <text className="stop" x={Math.max(across - days * DAY * hour + 26, Math.min(across - 26, (x(longest.from) + x(longest.until)) / 2))} y={top + 12} textAnchor="middle">
          filter off
        </text>
      )}
      {marks.map(({ tick, by, titles }) => (
        <g key={`${by} ${tick}`} className="deed" data-by={by}>
          <title>{titles.join(', ')}</title>
          {by === 'hand' ? <path d={`M${x(tick)} ${top}V${foot}`} /> : <path d={`M${x(tick)} ${foot}v5`} />}
        </g>
      ))}
      {isTold && last && (
        <text className="done" x={x(last.tick) + (isLate ? -5 : 5)} y={foot - 6} textAnchor={isLate ? 'end' : 'start'}>
          {uncapital(last.titles[0]!)}
        </text>
      )}
    </>
  );
}

const PLAIN = { width: 456, height: 104, foot: 24 } as const;

/** Thirty days of a reading that keeps no stock. */
export function PlainFigure({ reading, tank }: { reading: ReadingId; tank: LabTank }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const course = courseFor(gauge, tank);
  if (!course) return null;
  const hour = PLAIN.width / (RECORDED_DAYS * DAY);
  return (
    <svg className="figure-days" width={PLAIN.width} height={PLAIN.height + PLAIN.foot} role="img" aria-label={`${GAUGES[gauge].name}, the last thirty days`}>
      <Strip course={course} tick={tank.state.tick} height={PLAIN.height} hour={hour} across={PLAIN.width} />
      <Happened tank={tank} days={RECORDED_DAYS} hour={hour} across={PLAIN.width} top={0} foot={PLAIN.height} />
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
const ZERO = 84;
const ROOM = 72;
const [LEFT_TOP, LEFT_HIGH] = [172, 82];
const FOOT = LEFT_TOP + LEFT_HIGH;
/** Thirty days under the ten, on a line of their own. */
const [MONTH_TOP, MONTH_HIGH] = [FOOT + 42, 30];
export const BALANCE_HEIGHT = MONTH_TOP + MONTH_HIGH + 4;

const TONES = {
  feeds: ['#8c9ba3', '#a9b6bd', '#c3cdd2', '#d9e0e3'],
  drains: ['#0b76a3', '#5aa9c9', '#93c7db', '#c2dfea'],
} as const;

const tenth = (pixels: number): string => pixels.toFixed(1);

/** A line through some levels that never rises over the higher of two neighbours nor falls under the lower: what is stacked on it cannot cross it. */
const smooth = (xs: readonly number[], ys: readonly number[]): string =>
  xs
    .slice(1)
    .map((x, i) => {
      const middle = tenth((xs[i]! + x) / 2);
      return `C${middle} ${tenth(ys[i]!)} ${middle} ${tenth(ys[i + 1]!)} ${tenth(x)} ${tenth(ys[i + 1]!)}`;
    })
    .join('');

/** Each part of a side stacked on the one before it, the largest against the line. */
function Stacked({ parts, side, spans, x, scale }: { parts: Part[]; side: Side; spans: Balance['spans']; x: (tick: number) => number; scale: number }): ReactElement {
  const away = side === 'feeds' ? -1 : 1;
  const [first, last] = [spans[0]!, spans.at(-1)!];
  const xs = [Math.max(LEFT, x(first.from)), ...spans.map(({ from, until }) => Math.max(LEFT, x((from + until) / 2))), x(last.until)];
  const held = (column: readonly number[]): number[] => [column[0]!, ...column, column.at(-1)!];
  let stood = spans.map(() => 0);
  return (
    <g data-side={side}>
      {parts.map(({ name, pace }, i) => {
        const under = stood;
        stood = under.map((from, step) => from + pace[step]! * scale);
        const [inner, outer] = [held(under), held(stood)].map((column) => column.map((level) => ZERO + away * level)) as [number[], number[]];
        const back = [...xs].reverse();
        return <path key={name} d={`M${tenth(xs[0]!)} ${tenth(outer[0]!)}${smooth(xs, outer)}L${tenth(back[0]!)} ${tenth(inner.at(-1)!)}${smooth(back, inner.reverse())}z`} fill={TONES[side][i]} />;
      })}
    </g>
  );
}

const ROW = 16;

function Named({ parts, side }: { parts: Part[]; side: Side }): ReactElement {
  return (
    <>
      {parts.map(({ name, now }, i) => {
        const y = side === 'feeds' ? ZERO - 14 - i * ROW : ZERO + 23 + i * ROW;
        return (
          <g key={name} className="part" data-side={side}>
            <rect x={NOW + 12} y={y - 9} width="9" height="9" rx="2" fill={TONES[side][i]} />
            <text x={NOW + 27} y={y}>
              {name}
            </text>
            <text className="sum" x={WIDTH} y={y} textAnchor="end">
              {sayFigure(now)}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** Stems with room for words between them. More are told beside the chart. */
const FEW = 3;

/** What was done in one go, as a stem on the side it moved, as long as it was large beside the rest: it has no pace to be drawn at. The largest is told. */
function Deeds({ deeds, x, unit }: { deeds: Balance['deeds']; x: (tick: number) => number; unit: string }): ReactElement | null {
  if (deeds.length === 0) return null;
  const largest = deeds.reduce((a, b) => (b.amount >= a.amount ? b : a));
  const end = ({ side, amount }: Balance['deeds'][number]): number => ZERO + (side === 'feeds' ? -1 : 1) * Math.max(6, (ROOM + 3) * (amount / largest.amount));
  const at = x(largest.tick);
  const isLate = at > LEFT + DAYS_WIDE / 2;
  const says = `${largest.name}, ${sayFigure(largest.amount)} ${unit} at once`;
  return (
    <g className="at-once">
      {deeds.map((deed) => (
        <g key={`${deed.name} ${deed.tick} ${deed.side}`} data-by={deed.by}>
          <path d={`M${tenth(x(deed.tick))} ${ZERO}V${tenth(end(deed))}`} />
          <circle cx={x(deed.tick)} cy={end(deed)} r="2.6" />
        </g>
      ))}
      {deeds.length > FEW ? (
        <text x={NOW + 12} y={end(largest) + 4}>
          {says}
        </text>
      ) : (
        <text x={at + (isLate ? -7 : 7)} y={end(largest) + 4} textAnchor={isLate ? 'end' : 'start'}>
          {says}
        </text>
      )}
    </g>
  );
}

/** Which way what is left goes, this hour. */
function sayNet({ feeds, drains, per }: Balance): string {
  const sum = (parts: Part[]): number => parts.reduce((all, { now }) => all + now, 0);
  const net = sum(feeds) - sum(drains);
  const says = sayFigure(Math.abs(net));
  return says === '0' ? 'holding level' : `${net > 0 ? 'rising' : 'falling'} ${says} ${per === 'day' ? 'a day' : 'an hour'}`;
}

/** What feeds a stock over the line, what drains it under, and what is left of it beneath, on one clock; and its thirty days, slim. */
export function BalanceFigure({ reading, tank, balance }: { reading: ReadingId; tank: LabTank; balance: Balance }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const [course, month] = [courseFor(gauge, tank, MOVED_DAYS), courseFor(gauge, tank)];
  if (!course || !month) return null;
  const { feeds, drains, spans, deeds, unit, paceUnit } = balance;
  const { tick } = tank.state;
  const hour = DAYS_WIDE / (MOVED_DAYS * DAY);
  const x = (at: number): number => NOW + (at - tick) * hour;
  const most = Math.max(1e-12, ...[feeds, drains].flatMap((parts) => spans.map((_, step) => parts.reduce((sum, { pace }) => sum + pace[step]!, 0))));
  const scale = ROOM / most;
  const y = levelIn(course, LEFT_HIGH);
  const { low, high } = standingOf(tank).edges[gauge] ?? {};
  const edges = ([[low?.watch, 'watch'], [low?.alert, 'alert'], [high?.watch, 'watch'], [high?.alert, 'alert']] as const).flatMap(([value, name]) =>
    value !== undefined && y(value) >= 0 && y(value) <= LEFT_HIGH ? [{ value, name, at: LEFT_TOP + y(value) }] : []
  );
  const told = edges.filter(({ at, value }, i) => at < FOOT - 16 && edges.findIndex((other) => Math.abs(other.at - at) < 14 || other.value === value) === i);
  const now = Math.max(LEFT_TOP + 12, Math.min(FOOT, LEFT_TOP + y(course.points.at(-1)!.at(-1)!.value) + 5));
  return (
    <svg className="figure-days" width={WIDTH} height={BALANCE_HEIGHT} role="img" aria-label={`${GAUGES[gauge].name}: what fed it, what drained it and what was left, over the last ten days`}>
      <Stacked parts={feeds} side="feeds" {...{ spans, x, scale }} />
      <Stacked parts={drains} side="drains" {...{ spans, x, scale }} />
      <g transform={`translate(0 ${LEFT_TOP})`}>
        <Strip course={course} tick={tick} height={LEFT_HIGH} hour={hour} across={NOW} />
      </g>
      {edges.map(({ value, name, at }) => (
        <path key={`${name} ${value}`} className="edge" data-edge={name} d={`M${LEFT} ${at}H${NOW}`} />
      ))}
      <path className="base" d={`M${LEFT} ${FOOT}H${NOW}`} />
      <Happened tank={tank} days={MOVED_DAYS} hour={hour} across={NOW} top={TOP} foot={FOOT} isTold={deeds.length === 0} />
      <Deeds deeds={deeds} x={x} unit={unit} />
      <path className="zero" d={`M${LEFT} ${ZERO}H${NOW}`} />

      <text className="head" x={LEFT - 10} y={ZERO - 24} textAnchor="end">
        What feeds it
      </text>
      <text x={LEFT - 10} y={ZERO - 8} textAnchor="end">
        {paceUnit}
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
      <text className="net" x={NOW + 12} y={ZERO + 4}>
        {sayNet(balance)}
      </text>
      <Named parts={feeds} side="feeds" />
      <Named parts={drains} side="drains" />
      <circle className="now" data-out={isOut(course.severity) || undefined} cx={NOW} cy={now - 5} r="4.5" />
      <text className="stands" data-out={isOut(course.severity) || undefined} x={NOW + 12} y={now}>
        {course.value} now
      </text>
      {Array.from({ length: MOVED_DAYS / 2 }, (_, i) => MOVED_DAYS - i * 2)
        .filter((ago) => tick >= ago * DAY)
        .map((ago) => (
          <text key={ago} x={x(tick - ago * DAY)} y={FOOT + 19} textAnchor={ago === MOVED_DAYS ? 'start' : 'middle'}>
            day {dayOf(tick - ago * DAY)}
          </text>
        ))}
      <text x={NOW} y={FOOT + 19} textAnchor="end">
        now
      </text>
      <Month course={month} tick={tick} />
    </svg>
  );
}

function Month({ course, tick }: { course: Course; tick: number }): ReactElement {
  const values = course.points.flat().map(({ value }) => value);
  return (
    <g transform={`translate(0 ${MONTH_TOP})`}>
      <Strip course={course} tick={tick} height={MONTH_HIGH} hour={DAYS_WIDE / (RECORDED_DAYS * DAY)} across={NOW} />
      <text x={LEFT - 10} y={MONTH_HIGH / 2 + 4} textAnchor="end">
        thirty days
      </text>
      <text x={NOW + 12} y={MONTH_HIGH / 2 + 4}>
        {say(course.gauge, Math.min(...values))} to {sayWithUnit(course.gauge, Math.max(...values))}
      </text>
    </g>
  );
}
