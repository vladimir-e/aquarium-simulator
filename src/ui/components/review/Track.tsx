import React from 'react';
import {
  ALERT_LABEL,
  normalize,
  tickToFraction,
  dayGridTicks,
  type AlertMark,
  type TickRange,
  type TickSpan,
  type TrackDef,
  type TrackLine,
} from '../../review';
import { figure } from '../../run';
import type { Timeline } from '../../hooks/useTimeline';
import { INSET_FOCUS } from '../ui/focus';

/** The band's own coordinate space; the SVG stretches it to whatever slot it gets. */
const VIEW_W = 1000;
const VIEW_H = 100;
/** Head- and footroom, so a peak or a trough is not clipped by the band edge. */
const PAD = 6;

/** The runs of samples a line has a value at: it breaks over the hours it has none. */
function strokes({ values, extent, decimals }: TrackLine): { i: number; at: number }[][] {
  const runs: { i: number; at: number }[][] = [];
  if (extent === null) return runs;
  values.forEach((value, i) => {
    if (value === null) return;
    if (i === 0 || values[i - 1] === null) runs.push([]);
    runs[runs.length - 1].push({ i, at: normalize(value, extent, decimals) });
  });
  return runs;
}

interface TrackProps {
  lines: TrackLine[];
  /** Tick of each sample, sharing its index with every line's values. */
  ticks: number[];
  range: TickRange | null;
  /** Lit hours behind the lines. */
  lit?: TickSpan[];
  /** The playhead, drawn across the band. */
  at?: number | null;
  label: string;
  /** The band has no height of its own — whatever sizes it says how tall. */
  className?: string;
}

/**
 * One band of the timeline: a few lines over a shared x-axis, each normalised
 * to its own extent. No fill under a line — a band is a shape to compare, not
 * an area to read — and the only colour in it is the series palette.
 */
export const Track = React.memo(function Track({
  lines,
  ticks,
  range,
  lit = [],
  at = null,
  label,
  className = '',
}: TrackProps): React.JSX.Element {
  const x = (tick: number): number =>
    range ? tickToFraction(tick, range.minTick, range.maxTick) * VIEW_W : 0;
  const y = (norm: number): number => PAD + (1 - norm) * (VIEW_H - 2 * PAD);

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className={`block w-full ${className}`}
    >
      {lit.map((span) => (
        <rect
          key={`lit-${span.from}`}
          data-lit
          x={x(span.from)}
          y={0}
          width={Math.max(0, x(span.to) - x(span.from))}
          height={VIEW_H}
          className="fill-band"
          opacity={0.3}
        />
      ))}

      {lines.map((line) =>
        strokes(line).map((stroke) => (
          <polyline
            key={`${line.key}-${stroke[0].i}`}
            data-line={line.key}
            points={stroke.map(({ i, at }) => `${x(ticks[i])},${y(at)}`).join(' ')}
            fill="none"
            stroke={line.color}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))
      )}

      {at !== null && (
        <line
          data-playhead
          x1={x(at)}
          x2={x(at)}
          y1={0}
          y2={VIEW_H}
          className="stroke-accent"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
});

interface TrackCaptionProps {
  def: TrackDef;
  lines: TrackLine[];
  /** Which of the lines' samples the playhead is on, where the window holds one. */
  sample: number | null;
  /** Canonical °C → the reader's unit, so a caption matches the readings. */
  displayTemp: (celsius: number) => number;
  /** State each line's extent too — the scale it was normalised against. */
  extents?: boolean;
  className?: string;
}

/**
 * What a track is showing: its name, then one chip per line carrying the value
 * at the playhead. Sans, tabular, ink — the colour is spent on the dot.
 */
export function TrackCaption({
  def,
  lines,
  sample,
  displayTemp,
  extents = false,
  className = '',
}: TrackCaptionProps): React.JSX.Element {
  const text = (line: TrackLine, value: number | null): string =>
    figure(value !== null && line.key === 'temp' ? displayTemp(value) : value, line.decimals);

  return (
    <div className={`flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 ${className}`}>
      <span className="text-[11px] leading-[14px] text-ink-2">{def.title}</span>
      {lines.map((line) => (
        <span key={line.key} className="inline-flex items-baseline gap-1 text-[11px] leading-[14px]">
          <span
            aria-hidden
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: line.color }}
          />
          <span className="text-ink-3">{line.label}</span>
          {sample !== null && (
            <span className="tabular-nums text-ink">
              {text(line, line.values[sample])}
            </span>
          )}
          {extents && line.extent !== null && (
            <span className="tabular-nums text-ink-3">
              {text(line, line.extent.min)}–{text(line, line.extent.max)}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

interface TimeAxisProps {
  range: TickRange | null;
  /** Ticks a keeper acted on. */
  actions: number[];
  alerts: AlertMark[];
  at: number;
  /** The playhead is parked rather than riding the live edge. */
  parked: boolean;
  className?: string;
}

/**
 * The shared x-axis under the tracks: midnights, what happened, and where the
 * playhead stands. Alerts are the only red on the timeline; an action is the
 * keeper's own mark, so it takes the accent.
 */
export function TimeAxis({
  range,
  actions,
  alerts,
  at,
  parked,
  className = '',
}: TimeAxisProps): React.JSX.Element {
  const left = (tick: number): string =>
    `${(range ? tickToFraction(tick, range.minTick, range.maxTick) : 0) * 100}%`;

  return (
    <div className={`relative h-3.5 ${className}`}>
      <span aria-hidden className="absolute inset-x-0 top-1.5 h-0.5 bg-hairline" />
      {dayGridTicks(range).map((day) => (
        <span
          key={`day-${day}`}
          aria-hidden
          data-mark="day"
          data-tick={day}
          className="absolute top-1 h-1.5 w-px bg-hairline"
          style={{ left: left(day) }}
        />
      ))}
      {actions.map((tick) => (
        <span
          key={`act-${tick}`}
          aria-hidden
          data-mark="action"
          data-tick={tick}
          className="absolute top-0.5 h-2.5 w-0.5 bg-accent"
          style={{ left: left(tick) }}
        />
      ))}
      {alerts.map((mark) => (
        <span
          key={`alert-${mark.kind}-${mark.tick}`}
          aria-hidden
          data-mark="alert"
          data-tick={mark.tick}
          title={`${ALERT_LABEL[mark.kind]} @${mark.tick}`}
          className="absolute top-0.5 h-2.5 w-0.5 bg-alert"
          style={{ left: left(mark.tick) }}
        />
      ))}
      <span
        aria-hidden
        data-mark="playhead"
        data-tick={at}
        data-parked={parked}
        className={`absolute top-0.5 h-2.5 w-2.5 -translate-x-1/2 rounded-full ${parked ? 'bg-accent' : 'bg-ink'}`}
        style={{ left: left(at) }}
      />
    </div>
  );
}

/** The stack laid out two ways: the strip the spine has room for, or the page. */
export type StackLayout = 'spine' | 'page';

const STACK: Record<StackLayout, string> = {
  spine: 'min-h-0 flex-1 gap-1.5',
  page: 'gap-3 md:min-h-0 md:flex-1',
};

const BAND: Record<StackLayout, string> = {
  spine: 'min-h-0 flex-1 gap-0.5',
  page: 'gap-1 max-md:h-24 md:min-h-0 md:flex-1',
};

interface TrackStackProps {
  timeline: Timeline;
  /** The tracks to draw, in the order they stack. */
  defs: TrackDef[];
  /** What the drag region reads out as. */
  label: string;
  displayTemp: (celsius: number) => number;
  extents?: boolean;
  layout: StackLayout;
}

/**
 * Every track over one axis, under one drag. The spine and History draw the
 * same run, so they draw it with this — the render half of the invariant that
 * `useTimeline` holds on the data side.
 */
export function TrackStack({
  timeline,
  defs,
  label,
  displayTemp,
  extents = false,
  layout,
}: TrackStackProps): React.JSX.Element {
  const { ticks, range, lit, sample, scrub } = timeline;
  const lines = timeline.lines(defs);

  return (
    <div
      {...scrub.surface(label)}
      className={`flex cursor-ew-resize touch-none flex-col ${STACK[layout]} ${INSET_FOCUS}`}
    >
      {defs.map((def) => (
        <div key={def.id} className={`flex flex-col ${BAND[layout]}`}>
          <TrackCaption
            def={def}
            lines={lines[def.id]}
            sample={sample}
            displayTemp={displayTemp}
            extents={extents}
            className="shrink-0"
          />
          <Track
            lines={lines[def.id]}
            ticks={ticks}
            range={range}
            lit={lit}
            at={scrub.at}
            label={def.title}
            className="min-h-0 flex-1"
          />
        </div>
      ))}
    </div>
  );
}
