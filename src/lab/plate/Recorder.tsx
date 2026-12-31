import { memo, useId, useMemo, type ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import { LENS_IDS, lensOf, type LensId } from '../lenses/lenses.js';
import { RECORDED_DAYS, filterStops, marksOf, traceOf, type Trace } from '../lenses/record.js';
import { useLab } from '../tank/context.js';
import { FORWARDS } from '../tank/lab.js';
import type { LabTank } from '../terms.js';

const DAYS_SHOWN = 44;
const WIDTH = 642;
/** Pixels an hour, and the line the record stops at. */
const HOUR = WIDTH / DAYS_SHOWN / 24;
const NOW = RECORDED_DAYS * 24 * HOUR;
const PAD = 3;

const AXIS = [30, 20, 10];

/** A trace as it is drawn, laid out from its last sample so that the hours since only shift it. */
function lined(points: Trace['points'], from: number, y: (value: number) => number): string {
  return points.map((run) => run.map(({ tick, value }, i) => `${i === 0 ? 'M' : 'L'}${((tick - from) * HOUR).toFixed(1)} ${y(value).toFixed(1)}`).join('')).join('');
}

const Strip = memo(function Strip({ trace, now, height }: { trace: Trace; now: number; height: number }): ReactElement {
  const clip = useId();
  const { gauge, points, domain, band } = trace;
  const [least, most] = domain;
  const y = (value: number): number => height - PAD - ((value - least) / (most - least)) * (height - 2 * PAD);
  const within = (level: number): number => Math.max(0, Math.min(height, level));
  const line = lined(points, now, y);
  const first = points.find((run) => run.length > 0)![0]!;
  const start = (first.tick - now) * HOUR;
  const [top, foot] = [band.high === undefined ? 0 : within(y(band.high)), band.low === undefined ? height : within(y(band.low))];

  if (gauge === 'light') {
    return (
      <g transform={`translate(${NOW} 0)`}>
        <path d={`${line}V${height - PAD}H${start}z`} fill="var(--lamp)" fillOpacity=".34" />
        <path d={line} fill="none" stroke="#a77b16" />
      </g>
    );
  }
  const out = [
    { id: `${clip}-high`, from: 0, to: top, edge: top },
    { id: `${clip}-low`, from: foot, to: height, edge: foot },
  ].filter(({ from, to }) => to - from >= 1);
  return (
    <g transform={`translate(${NOW} 0)`}>
      {(band.high !== undefined || band.low !== undefined) && <rect x={-NOW} y={top} width={NOW} height={Math.max(0, foot - top)} fill="var(--band)" />}
      <path className="ink" d={line} />
      {out.map(({ id, from, to, edge }) => (
        <g key={id} data-out={edge === top && from === 0 ? 'high' : 'low'}>
          <clipPath id={id}>
            <rect x={-NOW} y={from} width={NOW} height={to - from} />
          </clipPath>
          <g clipPath={`url(#${id})`}>
            <path d={`${line}V${edge}H${start}z`} fill="var(--alizarin)" fillOpacity=".2" />
            <path className="stained" d={line} />
          </g>
        </g>
      ))}
    </g>
  );
});

function Row({ id, tank, height, top }: { id: LensId; tank: LabTank; height: number; top: number }): ReactElement {
  const trace = useMemo(() => traceOf(lensOf(id), tank), [id, tank]);
  return <g transform={`translate(0 ${top + 1})`}>{trace && <Strip trace={trace} now={tank.state.tick} height={height - 4} />}</g>;
}

function Head({ id, tank, height }: { id: LensId; tank: LabTank; height: number }): ReactElement {
  const follow = useLab((lab) => lab.follow);
  const isFollowed = useLab(({ lens }) => lens === id);
  const lens = lensOf(id);
  const trace = useMemo(() => traceOf(lens, tank), [lens, tank]);
  const isOut = trace?.severity === 'watch' || trace?.severity === 'alert';
  return (
    <li style={{ height }}>
      <button aria-pressed={isFollowed} onClick={() => follow(id)}>
        {lens.name}
      </button>
      {trace && (
        <>
          <span className="label">{trace.label}</span>
          <b className="figure" data-out={isOut || undefined}>
            {trace.value}
            <span className="label"> {trace.unit}</span>
          </b>
        </>
      )}
    </li>
  );
}

const STOP_LABEL = 52;

/** One row a lens on one clock: thirty days behind the line, fourteen ahead of it. `rowHeight` is what the chips above leave each. */
export function Recorder({ id, tank, rowHeight }: { id: PresetId; tank: LabTank; rowHeight: number }): ReactElement {
  const forward = useLab((lab) => lab.forward);
  const ready = useLab((lab) => lab.running?.kind !== 'forward' && lab.running?.kind !== 'open');
  const now = tank.state.tick;
  const x = (tick: number): number => NOW + (tick - now) * HOUR;
  const marks = useMemo(() => marksOf(tank), [tank]);
  const stops = useMemo(() => filterStops(tank), [tank]);
  const height = rowHeight * LENS_IDS.length;
  const longest = stops.reduce<(typeof stops)[number] | null>((a, b) => (a && a.until - a.from >= b.until - b.from ? a : b), null);
  const stopAt = longest && Math.max(STOP_LABEL / 2, Math.min(NOW - STOP_LABEL / 2 - 4, (x(longest.from) + x(longest.until)) / 2));
  const born = tank.history.ticks[0] ?? now;
  const isYoung = now - born < (RECORDED_DAYS - 1) * 24;

  return (
    <section className="panel recorder" aria-label="Systems">
      <h2>Systems</h2>
      <ol className="rows">
        {LENS_IDS.map((lens) => (
          <Head key={lens} id={lens} tank={tank} height={rowHeight} />
        ))}
      </ol>
      <div className="clock-face">
        {AXIS.filter((ago) => stopAt === null || Math.abs((RECORDED_DAYS - ago) * 24 * HOUR + (ago === RECORDED_DAYS ? 26 : 0) - stopAt) > STOP_LABEL / 2 + (ago === RECORDED_DAYS ? 26 : 8)).map((ago) => (
          <span key={ago} className="label ago" data-first={ago === RECORDED_DAYS || undefined} style={{ left: (RECORDED_DAYS - ago) * 24 * HOUR }}>
            {ago === RECORDED_DAYS ? '30 days ago' : ago}
          </span>
        ))}
        {stopAt !== null && (
          <span className="label stop" style={{ left: stopAt }}>
            filter off
          </span>
        )}
        <svg className="record" width={WIDTH} height={height + 8} role="img" aria-label="The last thirty days">
          <g transform="translate(0 8)">
            {isYoung && <path className="born" d={`M${x(born).toFixed(1)} 0V${height}`} />}
            {LENS_IDS.map((lens, i) => (
              <Row key={lens} id={lens} tank={tank} height={rowHeight} top={i * rowHeight} />
            ))}
            {stops.map(({ from, until }) => (
              <g key={from} className="stopped" data-stop>
                <rect x={x(from)} width={Math.max(1, x(until) - x(from))} height={height} />
                <path d={`M${x(from)} 0V${height}M${x(until)} 0V${height}`} />
              </g>
            ))}
          </g>
          {marks.map(({ tick, by, titles }) => (
            <g key={`${by} ${tick}`} className="deed" data-by={by}>
              <title>{titles.join(', ')}</title>
              {by === 'hand' ? (
                <>
                  <path d={`M${x(tick).toFixed(1)} 8V${height + 8}`} />
                  <circle cx={x(tick).toFixed(1)} cy="4" r="3.2" />
                </>
              ) : (
                <path d={`M${x(tick).toFixed(1)} 4v4`} />
              )}
            </g>
          ))}
        </svg>
        <div className="ahead" style={{ left: NOW }}>
          <div className="forwards" role="group" aria-label="Carry on under its keeper">
            {FORWARDS.map((days) => (
              <button key={days} disabled={!ready} onClick={() => void forward(id, days)} aria-label={`Forward ${days} ${days === 1 ? 'day' : 'days'}`}>
                +{days}
                {days === 1 && ' day'}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
