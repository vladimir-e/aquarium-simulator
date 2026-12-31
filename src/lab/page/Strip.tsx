import { memo, useId, type ReactElement } from 'react';
import type { Course } from '../lenses/record.js';

const PAD = 3;

const tenth = (pixels: number): number => Math.round(pixels * 10) / 10;

type At = (point: { tick: number; value: number }) => string;

const lined = (points: Course['points'], at: At): string => points.map((run) => `M${run.map(at).join('L')}`).join('');

/** Each run of a trace closed along one level. */
const filled = (points: Course['points'], at: At, x: (tick: number) => number, level: number): string =>
  points.flatMap((run) => (run.length > 0 ? [`M${run.map(at).join('L')}V${level}H${tenth(x(run[0]!.tick))}z`] : [])).join('');

/** How high a figure is drawn in a strip of so many pixels. */
export const levelIn = ({ domain: [least, most] }: Pick<Course, 'domain'>, height: number): ((value: number) => number) => {
  const room = height - 2 * PAD;
  return (value) => height - PAD - ((value - least) / (most - least)) * room;
};

/** A figure over its days, `hour` pixels to one, the line it stops at `now` pixels across: its band washed, its time out of it stained. */
export const Strip = memo(function Strip({ course, tick: now, height, hour, across }: { course: Course; tick: number; height: number; hour: number; across: number }): ReactElement {
  const clip = useId();
  const { gauge, points, bands } = course;
  const x = (tick: number): number => (tick - now) * hour;
  const y = levelIn(course, height);
  const within = (level: number): number => Math.max(0, Math.min(height, level));
  const at: At = ({ tick, value }) => `${tenth(x(tick))} ${tenth(y(value))}`;
  const line = lined(points, at);

  if (gauge === 'light') {
    return (
      <g className="strip" transform={`translate(${across} 0)`}>
        <path d={filled(points, at, x, height - PAD)} fill="var(--lamp)" fillOpacity=".34" />
        <path d={line} fill="none" stroke="#a77b16" />
      </g>
    );
  }

  const held = bands.map(({ from, until, low, high }) => ({
    from: x(from),
    width: x(until) - x(from),
    isBanded: low !== undefined || high !== undefined,
    top: high === undefined ? 0 : within(y(high)),
    foot: low === undefined ? height : within(y(low)),
  }));
  const values = points.flat();
  const first = held.find(({ isBanded }) => isBanded);
  const began = values[0] && x(values[0].tick);
  const hasBeenOut = (side: 'low' | 'high'): boolean =>
    bands.some(({ from, until, [side]: edge }) => edge !== undefined && values.some(({ tick, value }) => tick >= from && tick <= until && (side === 'low' ? value < edge : value > edge)));
  const sides = [
    { side: 'high', level: height, past: held.map(({ top, ...band }) => ({ ...band, y: 0, height: top })) },
    { side: 'low', level: 0, past: held.map(({ foot, ...band }) => ({ ...band, y: foot, height: height - foot })) },
  ] as const;
  return (
    <g className="strip" transform={`translate(${across} 0)`}>
      {first && began !== undefined && began < first.from && <rect x={began} y={first.top} width={first.from - began} height={Math.max(0, first.foot - first.top)} fill="var(--band)" />}
      {held.map(({ from, width, isBanded, top, foot }) => isBanded && <rect key={from} x={from} y={top} width={width} height={Math.max(0, foot - top)} fill="var(--band)" />)}
      <path className="ink" d={line} />
      {sides.map(
        ({ side, level, past }) =>
          hasBeenOut(side) && (
            <g key={side} data-out={side}>
              <clipPath id={`${clip}-${side}`}>
                {past.map((each) => (
                  <rect key={each.from} x={each.from} y={each.y} width={each.width} height={each.height} />
                ))}
              </clipPath>
              <g clipPath={`url(#${clip}-${side})`}>
                <path d={filled(points, at, x, level)} fill="var(--alizarin)" fillOpacity=".2" />
                <path className="stained" d={line} />
              </g>
            </g>
          )
      )}
    </g>
  );
});
