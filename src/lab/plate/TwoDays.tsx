import type { ReactElement } from 'react';
import { GAUGES, say, type Edges, type GaugeId } from '../hands/gauges.js';
import { HOURS_AHEAD } from '../hands/forecast.js';
import { hourName } from '../tank/figures.js';

const HEIGHT = 178;
const LEFT = 42;
const [TOP, BOTTOM] = [10, HEIGHT - 24];

type Series = readonly (number | null)[];

/** The figures an axis runs between: from nothing, unless they all stand far from it. */
function domainOf(id: GaugeId, all: number[]): readonly [number, number] {
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const least = 4 * 10 ** -GAUGES[id].digits;
  const span = Math.max(high - low, least);
  if (low >= 0 && low < span * 1.5) return [0, Math.max(high * 1.15, least)];
  return [low - span * 0.25, high + span * 0.25];
}

/** One figure's next two days, with the act and without it, over its safe range. */
export function TwoDays({ gauge, left, done, edges, fromHour, width }: { gauge: GaugeId; left: Series | null; done: Series | null; edges: Edges; fromHour: number; width: number }): ReactElement {
  const values = [...(left ?? []), ...(done ?? [])].filter((value): value is number => value !== null);
  if (values.length === 0) return <svg width={width} height={HEIGHT} aria-hidden="true" />;
  const [low, high] = domainOf(gauge, values);
  const x = (hour: number): number => LEFT + (hour / HOURS_AHEAD) * (width - LEFT - 6);
  const y = (value: number): number => BOTTOM - ((value - low) / (high - low)) * (BOTTOM - TOP);
  const clamp = (value: number): number => Math.max(TOP, Math.min(BOTTOM, y(value)));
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
  const { low: least, high: most } = edges[gauge] ?? {};
  const safe = [most ? clamp(most.at) : TOP, least ? clamp(least.at) : BOTTOM] as const;

  const apart = (hour: number): number => Math.abs((left?.[hour] ?? 0) - (done?.[hour] ?? 0));
  let widest = 4;
  for (let hour = 5; hour <= 34; hour++) if (apart(hour) > apart(widest)) widest = hour;
  const [a, b] = [left?.[widest] ?? null, done?.[widest] ?? null];
  const labelled = a !== null && b !== null && apart(widest) >= 10 ** -GAUGES[gauge].digits && Math.abs(y(a) - y(b)) > 7;
  const beside = (value: number, isUpper: boolean): number => Math.max(TOP + 10, Math.min(BOTTOM - 4, y(value) + (isUpper ? -8 : 17)));
  const shift = widest > 28 ? 'end' : 'start';

  return (
    <svg width={width} height={HEIGHT} role="img" aria-label={`${GAUGES[gauge].name} over the next two days`}>
      {(least || most) && <rect x={LEFT} y={safe[0]} width={width - LEFT - 6} height={Math.max(0, safe[1] - safe[0])} fill="var(--band)" />}
      <path d={`M${LEFT} ${BOTTOM}H${width - 6}`} stroke="var(--hairline)" />
      {[low, (low + high) / 2, high].map((value) => (
        <text key={value} className="axis" x={LEFT - 7} y={y(value) + 4} textAnchor="end">
          {say(gauge, value)}
        </text>
      ))}
      {[0, 12, 24, 36, 48].map((hour) => (
        <text key={hour} className="axis" x={x(hour)} y={HEIGHT - 6} textAnchor={hour === 0 ? 'start' : hour === 48 ? 'end' : 'middle'}>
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
            do it
          </text>
        </>
      )}
    </svg>
  );
}
