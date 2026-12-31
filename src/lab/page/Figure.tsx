import type { ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { isOut, type Edge } from '../bands/bands.js';
import { GAUGES, gaugeOf, say, sayEdge, sayWithUnit, type GaugeId } from '../bands/gauges.js';
import { DAY, lasting, tenth, total, uncapital } from '../figures.js';
import { DEVICES, switchOff } from '../hands/devices.js';
import { dayOf } from '../../keeper/index.js';
import { sayFigure } from '../lenses/amounts.js';
import { isKeptBy } from '../lenses/mends.js';
import { courseFor, filterStops, marksOf, type Course } from '../lenses/record.js';
import { standingOf } from '../lenses/standing.js';
import { MOVED_DAYS, RECORDED_DAYS } from '../run/sampling.js';
import type { LabTank } from '../terms.js';
import type { Balance, DeedDone, Part, Side } from './balance.js';
import { Marked, Stopped, longestOf } from './Marks.js';
import { Strip, levelIn } from './Strip.js';

/** Hours a chart runs over at the least, for a tank a few of them old. */
const LEAST = 6;

/** Hours a tank has on record, of the last so many days: a chart starts where that does. */
const recordedIn = ({ state, history }: LabTank, days: number): number => Math.max(LEAST, Math.min(days * DAY, state.tick - (history.ticks[0] ?? state.tick)));

/** The least hours on record that thirty days are drawn for, under the ten. */
const LONG = (MOVED_DAYS + 1) * DAY;

/** That all there was of something was nothing, over the days on record. */
export const sayNone = (tank: LabTank): string => {
  const hours = recordedIn(tank, RECORDED_DAYS);
  return hours > (RECORDED_DAYS - 1) * DAY ? 'None in the last thirty days.' : 'None yet.';
};

const isNought = (gauge: GaugeId, value: number): boolean => Number(say(gauge, value)) === 0;

/** What a filter that stood still and a hand laid on the tank leave on some days, from top to foot. The filter's stop is drawn on what it keeps, and a keeper's visit stands at the end of the step it fell in, where there are steps. */
function Happened({ gauge, tank, days, x, from, until, top, foot, isTold = false }: { gauge: GaugeId; tank: LabTank; days: number; x: (tick: number) => number; from: number; until: number; top: number; foot: number; isTold?: boolean }): ReactElement {
  const [stops, marks] = [isKeptBy('filter', gauge) ? filterStops(tank, days) : [], marksOf(tank, days)];
  const longest = longestOf(stops);
  const isSaid = (title: string): boolean => longest !== null && title === FILTER_OFF;
  const last = marks.filter(({ by, titles }) => by === 'hand' && !titles.every(isSaid)).at(-1);
  const isLate = last !== undefined && x(last.tick) > (from + until) / 2;
  return (
    <>
      <Stopped stops={stops} {...{ x, top, foot }} />
      {longest && (
        <text className="stop" x={Math.max(from + 26, Math.min(until - 26, (x(longest.from) + x(longest.until)) / 2))} y={top + 12} textAnchor="middle">
          filter off
        </text>
      )}
      <Marked marks={marks} {...{ x, top, foot }} keeperAt={foot} />
      {isTold && last && (
        <text className="done" x={x(last.tick) + (isLate ? -5 : 5)} y={foot - 6} textAnchor={isLate ? 'end' : 'start'}>
          {uncapital(last.titles.find((title) => !isSaid(title))!)}
        </text>
      )}
    </>
  );
}

const FILTER_OFF = switchOff(DEVICES.filter.name);

const PLAIN = { width: 456, height: 104, foot: 24 } as const;

/** The least of a figure its own chart spans, so that one that hardly moves is drawn hardly moving. */
const STEADY = 0.1;

/** A figure with no band on a scale of its own: over all it ran, and no more, but for the light, that is drawn from the dark up. */
function fitted(course: Course): Course {
  if (course.gauge === 'light' || course.severity !== null) return course;
  const values = course.points.flat().map(({ value }) => value);
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const air = Math.max((most - least) * 0.15, (most * STEADY - (most - least)) / 2, 1e-9);
  return { ...course, domain: [Math.max(0, least - air), most + air] };
}

const rangeOf = ({ gauge, points }: Course): string => {
  const values = points.flat().map(({ value }) => value);
  const [least, most] = [say(gauge, Math.min(...values)), sayWithUnit(gauge, Math.max(...values))];
  return least === say(gauge, Math.max(...values)) ? `${most} throughout` : `${least} to ${most}`;
};

/** Thirty days of a reading that keeps no stock, or all of a younger tank's. */
export function PlainFigure({ reading, tank }: { reading: ReadingId; tank: LabTank }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const found = courseFor(gauge, tank);
  if (!found) return null;
  const course = fitted(found);
  const { width, height, foot } = PLAIN;
  const { low, high } = standingOf(tank).edges[gauge] ?? {};
  const y = levelIn(course, height);
  const isSeen = (edge: Edge | undefined): edge is Edge => edge !== undefined && y(edge.watch) > 0 && y(edge.watch) < height;
  const seenEdges = [...(isSeen(low) ? [`watch under ${sayEdge(gauge, low.watch)}`] : []), ...(isSeen(high) ? [`watch over ${sayEdge(gauge, high.watch)}`] : [])];
  const hours = recordedIn(tank, RECORDED_DAYS);
  const x = (tick: number): number => width + ((tick - tank.state.tick) * width) / hours;
  return (
    <svg className="figure-days" width={width} height={height + foot} role="img" aria-label={`${GAUGES[gauge].name}, the last ${lasting(hours)}: ${rangeOf(course)}`}>
      <Strip course={course} tick={tank.state.tick} height={height} hour={width / hours} across={width} />
      <Happened gauge={gauge} tank={tank} days={RECORDED_DAYS} x={x} from={0} until={width} top={0} foot={height} />
      <text y={height + 19}>{lasting(hours)} ago</text>
      <text x={width / 2} y={height + 19} textAnchor="middle">
        {[rangeOf(course), ...seenEdges].join(', ')}
      </text>
      <text x={width} y={height + 19} textAnchor="end">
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
const ZERO = 96;
const ROOM = 72;
const [LEFT_TOP, LEFT_HIGH] = [192, 82];
const FOOT = LEFT_TOP + LEFT_HIGH;
/** Thirty days under the ten, on a line of their own. */
const [MONTH_TOP, MONTH_HIGH] = [FOOT + 42, 30];
const AXIS = 24;

/** Pixels a reading's days are drawn in; none where all there was of it, and all that moved it, was nothing. */
export function figureHeight(reading: ReadingId, tank: LabTank, balance: Balance | null): number {
  const gauge = gaugeOf(reading);
  const isStill = !balance || (balance.deeds.length === 0 && [...balance.feeds, ...balance.drains].every(({ pace }) => pace.every((each) => sayFigure(each) === '0')));
  const course = courseFor(gauge, tank);
  if (!course || (isStill && course.severity !== 'alert' && course.points.flat().every(({ value }) => isNought(gauge, value)))) return 0;
  if (!balance) return PLAIN.height + PLAIN.foot;
  return recordedIn(tank, RECORDED_DAYS) >= LONG ? MONTH_TOP + MONTH_HIGH + 4 : FOOT + AXIS;
}

const TONES = {
  feeds: ['#8c9ba3', '#a9b6bd', '#c3cdd2', '#d9e0e3'],
  drains: ['#0b76a3', '#5aa9c9', '#93c7db', '#c2dfea'],
} as const;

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

function Legend({ parts, side }: { parts: Part[]; side: Side }): ReactElement {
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

/** The share of the largest a deed has to be for a stem of its own. */
const SHOWS = 0.05;
const LETTER = 5.9;

interface Named {
  key: string;
  says: string;
  x: number;
  y: number;
  isBefore: boolean;
}

/** One name to each kind of deed, by the end of its largest stem, or of another of its own where that is taken, and none over another. */
function namesOf(deeds: readonly DeedDone[], x: (tick: number) => number, end: (deed: DeedDone) => number, unit: string): Named[] {
  const kinds = new Map<string, DeedDone[]>();
  for (const deed of [...deeds].sort((a, b) => b.amount - a.amount)) kinds.set(`${deed.name} ${deed.side}`, [...(kinds.get(`${deed.name} ${deed.side}`) ?? []), deed]);
  const taken: { from: number; to: number; y: number }[] = [];
  return [...kinds].flatMap(([key, own]) => {
    const says = `${own[0]!.name}, ${sayFigure(own[0]!.amount)} ${unit} at once`;
    const wide = says.length * LETTER;
    for (const deed of own) {
      for (const isBefore of [x(deed.tick) > LEFT + DAYS_WIDE / 2, x(deed.tick) <= LEFT + DAYS_WIDE / 2]) {
        const at = x(deed.tick) + (isBefore ? -7 : 7);
        const [from, y] = [isBefore ? at - wide : at, end(deed) + 4];
        const isClear = from >= LEFT && from + wide <= NOW && taken.every((other) => Math.abs(other.y - y) >= 15 || from > other.to + 8 || from + wide < other.from - 8);
        if (!isClear) continue;
        taken.push({ from, to: from + wide, y });
        return [{ key, says, x: at, y, isBefore }];
      }
    }
    return [];
  });
}

/** What was done in one go, as a stem on the side it moved: it has no pace to be drawn at. */
function Deeds({ deeds, x, unit }: { deeds: Balance['deeds']; x: (tick: number) => number; unit: string }): ReactElement | null {
  if (deeds.length === 0) return null;
  const most = Math.max(...deeds.map(({ amount }) => amount));
  const shown = deeds.filter(({ amount }) => amount >= SHOWS * most);
  const end = ({ side, amount }: DeedDone): number => ZERO + (side === 'feeds' ? -1 : 1) * Math.max(6, (ROOM + 3) * (amount / most));
  return (
    <g className="at-once">
      {shown.map((deed) => (
        <g key={`${deed.name} ${deed.tick} ${deed.side}`} data-by={deed.by}>
          <path d={`M${tenth(x(deed.tick))} ${ZERO}V${tenth(end(deed))}`} />
          <circle cx={x(deed.tick)} cy={end(deed)} r="2.6" />
        </g>
      ))}
      {namesOf(shown, x, end, unit).map(({ key, says, x: at, y, isBefore }) => (
        <text key={key} x={at} y={y} textAnchor={isBefore ? 'end' : 'start'}>
          {says}
        </text>
      ))}
    </g>
  );
}

/** Which way what is left goes, this hour or over the day. */
function sayNet({ feeds, drains, per }: Balance): string {
  const sum = (parts: Part[]): number => total(parts.map(({ now }) => now));
  const net = sum(feeds) - sum(drains);
  const says = sayFigure(Math.abs(net));
  return says === '0' ? 'holding level' : `${net > 0 ? 'rising' : 'falling'} ${says} ${per === 'day' ? 'a day' : 'an hour'}`;
}

/** What each part of a balance is called, where it is no stock that is fed and drained. */
const HEADS: Partial<Record<ReadingId, readonly [feeds: string, drains: string, left: string]>> = {
  temp: ['What warms it', 'What cools it', 'Where it stands'],
  level: ['What fills it', 'What empties it', 'Where it stands'],
};

const HEADS_OF_ALL = ['What feeds it', 'What drains it', 'What is left'] as const;

/** Pixels two words beside the chart keep between them. */
const CLEAR = 16;

/** The ends of a band that show in a chart, its watch first. Two too near to tell apart are drawn as one. */
function edgesIn({ low, high }: { low?: Edge; high?: Edge }, y: (value: number) => number): { value: number; name: 'watch' | 'alert'; at: number }[] {
  const all = ([[low?.watch, 'watch'], [high?.watch, 'watch'], [low?.alert, 'alert'], [high?.alert, 'alert']] as const).flatMap(([value, name]) =>
    value !== undefined && y(value) >= -0.5 && y(value) <= LEFT_HIGH + 0.5 ? [{ value, name, at: LEFT_TOP + y(value) }] : []
  );
  return all.filter(({ at }, i) => all.findIndex((other) => Math.abs(other.at - at) < 6) === i);
}

/** The days a chart is marked at, by how many are behind it. */
function daysAgo(hours: number): number[] {
  if (hours < 2 * DAY) return [];
  const all = Math.floor(hours / DAY);
  const step = all > 5 ? 2 : 1;
  return Array.from({ length: Math.ceil(all / step) }, (_, i) => all - i * step).filter((ago) => ago > 0);
}

/** What feeds a stock over the line, what drains it under, and what is left of it beneath, on one clock; and its thirty days, slim. */
export function BalanceFigure({ reading, tank, balance }: { reading: ReadingId; tank: LabTank; balance: Balance }): ReactElement | null {
  const gauge = gaugeOf(reading);
  const [course, month] = [courseFor(gauge, tank, MOVED_DAYS), courseFor(gauge, tank)];
  if (!course || !month) return null;
  const { feeds, drains, spans, deeds, unit, paceUnit, as } = balance;
  const { tick } = tank.state;
  const [hours, long] = [recordedIn(tank, MOVED_DAYS), recordedIn(tank, RECORDED_DAYS)];
  const hour = DAYS_WIDE / hours;
  const x = (at: number): number => NOW + (at - tick) * hour;
  const inStep = (at: number): number => x(Math.max(tick - hours, spans.find(({ until }) => until >= at)?.until ?? at));
  const most = Math.max(1e-12, ...[feeds, drains].flatMap((parts) => spans.map((_, step) => parts.reduce((sum, { pace }) => sum + pace[step]!, 0))));
  const scale = ROOM / most;
  const y = levelIn(course, LEFT_HIGH);
  const edges = edgesIn(standingOf(tank).edges[gauge] ?? {}, y);
  const told = edges.filter(({ at }, i) => edges.findIndex((other) => Math.abs(other.at - at) < 14) === i);
  const isClear = (at: number): boolean => told.every((edge) => Math.abs(edge.at + 4 - at) >= CLEAR);
  const head = [FOOT - 1, LEFT_TOP + LEFT_HIGH / 2 + 5, LEFT_TOP + 24, LEFT_TOP + 62].find(isClear);
  const now = Math.max(LEFT_TOP + 12, Math.min(FOOT, LEFT_TOP + y(course.points.at(-1)!.at(-1)!.value) + 5));
  const [feedsHead, drainsHead, leftHead] = HEADS[reading] ?? HEADS_OF_ALL;
  return (
    <svg className="figure-days" width={WIDTH} height={figureHeight(reading, tank, balance)} role="img" aria-label={`${GAUGES[gauge].name}: what fed it, what drained it and what was left, over the last ${lasting(hours)}`}>
      <Stacked parts={feeds} side="feeds" {...{ spans, x, scale }} />
      <Stacked parts={drains} side="drains" {...{ spans, x, scale }} />
      <g transform={`translate(0 ${LEFT_TOP})`}>
        <Strip course={course} tick={tick} height={LEFT_HIGH} hour={hour} across={NOW} />
      </g>
      {edges.map(({ value, name, at }) => (
        <path key={`${name} ${value}`} className="edge" data-edge={name} d={`M${LEFT} ${at}H${NOW}`} />
      ))}
      <path className="base" d={`M${LEFT} ${FOOT}H${NOW}`} />
      <Happened gauge={gauge} tank={tank} days={hours / DAY} x={inStep} from={LEFT} until={NOW} top={TOP} foot={FOOT} isTold={deeds.length === 0} />
      <Deeds deeds={deeds} x={x} unit={unit} />
      <path className="zero" d={`M${LEFT} ${ZERO}H${NOW}`} />

      <text className="head" x={LEFT - 10} y={ZERO - (as ? 40 : 24)} textAnchor="end">
        {feedsHead}
      </text>
      <text x={LEFT - 10} y={ZERO - (as ? 24 : 8)} textAnchor="end">
        {paceUnit}
        {as && ','}
      </text>
      {as && (
        <text x={LEFT - 10} y={ZERO - 8} textAnchor="end">
          {as}
        </text>
      )}
      <text className="head" x={LEFT - 10} y={ZERO + 20} textAnchor="end">
        {drainsHead}
      </text>
      {head !== undefined && (
        <text className="head" x={LEFT - 10} y={head} textAnchor="end">
          {leftHead}
        </text>
      )}
      {told.map(({ value, name, at }) => (
        <text key={value} x={LEFT - 10} y={at + 4} textAnchor="end">
          {sayEdge(gauge, value)} {name}
        </text>
      ))}
      <text className="net" x={NOW + 12} y={ZERO + 4}>
        {sayNet(balance)}
      </text>
      <Legend parts={feeds} side="feeds" />
      <Legend parts={drains} side="drains" />
      <circle className="now" data-out={isOut(course.severity) || undefined} cx={NOW} cy={now - 5} r="4.5" />
      <text className="stands" data-out={isOut(course.severity) || undefined} x={NOW + 12} y={now}>
        {course.value} now
      </text>
      {daysAgo(hours).map((ago) => (
        <text key={ago} x={x(tick - ago * DAY)} y={FOOT + 19} textAnchor={x(tick - ago * DAY) < LEFT + 20 ? 'start' : 'middle'}>
          day {dayOf(tick - ago * DAY)}
        </text>
      ))}
      {hours < 2 * DAY && (
        <text x={LEFT} y={FOOT + 19}>
          {lasting(hours)} ago
        </text>
      )}
      <text x={NOW} y={FOOT + 19} textAnchor="end">
        now
      </text>
      {long >= LONG && <Month course={month} tick={tick} hours={long} />}
    </svg>
  );
}

/** What a balance draws, for whoever hears the page: each cause at its pace now, and what was done in one go. */
export function BalanceTold({ reading, balance }: { reading: ReadingId; balance: Balance }): ReactElement {
  const { feeds, drains, deeds, unit, paceUnit, as } = balance;
  const [feedsHead, drainsHead] = HEADS[reading] ?? HEADS_OF_ALL;
  const at = `${paceUnit}${as ? `, ${as}` : ''}`;
  const side = (head: string, parts: Part[]): ReactElement => (
    <li>
      {head}: {parts.length > 0 ? parts.map(({ name, now }) => `${name} ${sayFigure(now)}`).join(', ') + ` ${at}` : 'nothing'}
    </li>
  );
  return (
    <ul className="heard" aria-label={`${GAUGES[gaugeOf(reading)].name}, by cause`}>
      {side(feedsHead, feeds)}
      {side(drainsHead, drains)}
      <li>All told: {sayNet(balance)}</li>
      {deeds.map(({ name, tick, side: on, amount }) => (
        <li key={`${name} ${tick} ${on}`}>
          Day {dayOf(tick)}, {name} {on === 'feeds' ? 'put in' : 'took out'} {sayFigure(amount)} {unit} at once
        </li>
      ))}
    </ul>
  );
}

function Month({ course, tick, hours }: { course: Course; tick: number; hours: number }): ReactElement {
  return (
    <g transform={`translate(0 ${MONTH_TOP})`}>
      <Strip course={course} tick={tick} height={MONTH_HIGH} hour={DAYS_WIDE / hours} across={NOW} />
      <text x={LEFT - 10} y={MONTH_HIGH / 2 + 4} textAnchor="end">
        {hours > (RECORDED_DAYS - 1) * DAY ? 'thirty days' : lasting(hours)}
      </text>
      <text x={NOW + 12} y={MONTH_HIGH / 2 + 4}>
        {rangeOf(course)}
      </text>
    </g>
  );
}
