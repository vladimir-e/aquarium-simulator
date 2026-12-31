import { memo, useMemo, type ReactElement } from 'react';
import type { PresetId } from '../../presets/index.js';
import { isOut } from '../bands/bands.js';
import { inSentence, type GaugeId } from '../bands/gauges.js';
import { DAY } from '../figures.js';
import { LENS_IDS, lensOf, type LensId } from '../lenses/lenses.js';
import { filterStops, marksOf, traceOf, type Trace } from '../lenses/record.js';
import { placeOf, type Place } from '../page/places.js';
import { Strip } from '../page/Strip.js';
import { RECORDED_DAYS } from '../run/sampling.js';
import { useLab } from '../tank/context.js';
import { FORWARDS } from '../tank/lab.js';
import type { LabTank } from '../terms.js';

const DAYS_SHOWN = 44;
const WIDTH = 642;
/** Pixels an hour, and the line the record stops at. */
const HOUR = WIDTH / DAYS_SHOWN / DAY;
const NOW = RECORDED_DAYS * DAY * HOUR;
const AXIS = [30, 20, 10];

function Head({ id, trace, isFollowed, height, onGo }: { id: LensId; trace: Trace | null; isFollowed: boolean; height: number; onGo: (gauge: GaugeId) => void }): ReactElement {
  const follow = useLab((lab) => lab.follow);
  return (
    <li style={{ height }}>
      <button className="lens" aria-pressed={isFollowed} onClick={() => follow(id)}>
        <span data-lens-name={id}>{lensOf(id).name}</span>
      </button>
      {trace && (
        <button className="trace" aria-label={`Go into ${inSentence(trace.gauge)}, ${trace.value} ${trace.unit}`} onClick={() => onGo(trace.gauge)}>
          <span className="label">{trace.label}</span>
          <b className="figure" data-out={isOut(trace.severity) || undefined}>
            {trace.value}
            <span className="label"> {trace.unit}</span>
          </b>
        </button>
      )}
    </li>
  );
}

const STOP_LABEL = 52;

/** One row a lens on one clock: thirty days behind the line, fourteen ahead of it. `rowHeight` is what the chips above leave each. */
export const Recorder = memo(function Recorder({ id, tank, followed, rowHeight, onGo }: { id: PresetId; tank: LabTank; followed: LensId; rowHeight: number; onGo: (place: Place) => void }): ReactElement {
  const forward = useLab((lab) => lab.forward);
  const ready = useLab((lab) => lab.running?.kind !== 'forward' && lab.running?.kind !== 'open');
  const now = tank.state.tick;
  const x = (tick: number): number => NOW + (tick - now) * HOUR;
  const traces = useMemo(() => LENS_IDS.map((lens) => ({ lens, trace: traceOf(lensOf(lens), tank) })), [tank]);
  const marks = useMemo(() => marksOf(tank), [tank]);
  const stops = useMemo(() => filterStops(tank), [tank]);
  const height = rowHeight * LENS_IDS.length;
  const longest = stops.reduce<(typeof stops)[number] | null>((a, b) => (a && a.until - a.from >= b.until - b.from ? a : b), null);
  const stopAt = longest && Math.max(STOP_LABEL / 2, Math.min(NOW - STOP_LABEL / 2 - 4, (x(longest.from) + x(longest.until)) / 2));
  const born = tank.history.ticks[0] ?? now;
  const isYoung = now - born < (RECORDED_DAYS - 1) * DAY;

  return (
    <section className="panel recorder" aria-label="Systems">
      <h2>Systems</h2>
      <ol className="rows">
        {traces.map(({ lens, trace }) => (
          <Head key={lens} id={lens} trace={trace} isFollowed={lens === followed} height={rowHeight} onGo={(gauge) => onGo(placeOf(gauge, tank.state))} />
        ))}
      </ol>
      <div className="clock-face">
        {AXIS.filter((ago) => stopAt === null || Math.abs((RECORDED_DAYS - ago) * DAY * HOUR + (ago === RECORDED_DAYS ? 26 : 0) - stopAt) > STOP_LABEL / 2 + (ago === RECORDED_DAYS ? 26 : 8)).map((ago) => (
          <span key={ago} className="label ago" data-first={ago === RECORDED_DAYS || undefined} style={{ left: (RECORDED_DAYS - ago) * DAY * HOUR }}>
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
            {traces.map(({ lens, trace }, i) => (
              <g key={lens} transform={`translate(0 ${i * rowHeight + 1})`}>
                {trace && <Strip course={trace} tick={now} height={rowHeight - 4} hour={HOUR} across={NOW} />}
              </g>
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
});
