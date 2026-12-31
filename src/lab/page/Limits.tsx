import { useId, type ReactElement } from 'react';
import type { ReadingId } from '../../readings/index.js';
import { drawingOf, proportion, type Species } from '../draw/catalogue.js';
import { capital } from '../figures.js';
import { isEdged, isHarming, isPast, limitsOf, sayLimit, type Limit } from '../lenses/limits.js';
import { speciesHeld } from '../lenses/species.js';
import type { LabTank } from '../terms.js';
import type { Place } from './places.js';
import { Portrait } from './Portrait.js';

const TRACK = 6;
/** Pixels a bar fades out over where its limit lies past the scale. */
const RUNS_ON = 16;

/** The scale some limits share: from the least any of them runs to, to the most. */
function scaleOf(limits: readonly Limit[]): readonly [number, number] {
  const all = limits.flatMap(({ scale, stands, carried }) => [...scale, stands, ...(carried === undefined ? [] : [carried])]);
  return [Math.min(...all), Math.max(...all)];
}

/** The scale several species share: to a little past where the first of them is harmed, so that one that stands far more does not flatten the rest. */
function sharedScale(limits: readonly Limit[]): readonly [number, number] {
  const [least, most] = scaleOf(limits);
  const loads = limits.filter(({ carried }) => carried !== undefined);
  if (loads.length === 0) return [least, most];
  const first = Math.min(...loads.map(({ harmed }) => harmed.high!));
  return [0, Math.max(first * 1.6, ...loads.flatMap(({ stands, carried }) => [stands * 1.08, carried! * 1.08]))];
}

/** One limit on its scale: where it is safe, where harm begins, and what the body has taken up. The water's line is drawn where it stands, unless something draws it over several. */
function Range({ limit, scale: [least, most], width, height, isShared = false }: { limit: Limit; scale: readonly [number, number]; width: number; height: number; isShared?: boolean }): ReactElement {
  const x = (value: number): number => Math.max(0, Math.min(1, (value - least) / (most - least || 1))) * width;
  const y = height / 2;
  const { kept, harmed, stands, carried } = limit;
  const [low, high] = [harmed.low === undefined ? 0 : x(harmed.low), harmed.high === undefined ? width : x(harmed.high)];
  const [from, to] = kept ? [kept.low === undefined ? low : x(kept.low), kept.high === undefined ? high : x(kept.high)] : [low, high];
  const [clip, runsOn] = [useId(), harmed.high !== undefined && harmed.high > most];
  const bar = (is: string, a: number, b: number): ReactElement | null => (b - a > 1 ? <rect data-zone={is} x={a} y={y - TRACK / 2} width={b - a} height={TRACK} rx={TRACK / 2} /> : null);
  return (
    <svg className="range" width={width} height={height} aria-hidden="true">
      {runsOn && (
        <mask id={clip}>
          <linearGradient id={`${clip}-out`}>
            <stop offset={1 - RUNS_ON / width} stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </linearGradient>
          <rect width={width} height={height} fill={`url(#${clip}-out)`} />
        </mask>
      )}
      <g {...(runsOn && { mask: `url(#${clip})` })}>
        {bar('past', 0, low - 1.5)}
        {bar('past', high + 1.5, width)}
        {bar('near', low, high)}
        {bar('kept', from, to)}
      </g>
      {!isShared && <path className="water" data-past={isPast(limit) || undefined} d={`M${x(stands)} ${y - 8}v16`} />}
      {carried !== undefined && <circle cx={Math.max(5, Math.min(width - 5, x(carried)))} cy={y} r="4.6" data-past={isHarming(limit) || undefined} />}
    </svg>
  );
}

const BEST = 'The dark part is where it does best.';
const hasBest = (limits: readonly Limit[]): boolean => limits.some(({ kept }) => kept !== undefined);

/** Everything in the water a species has a limit for, each on its own scale and leading to its reading. In brief, as a column, its edges are drawn and not written. */
export function Stands({ limits, isBrief, onGo }: { limits: Limit[]; isBrief: boolean; onGo: (place: Place) => void }): ReactElement {
  const hasLoads = limits.some(({ carried }) => carried !== undefined);
  return (
    <div className="stands" data-brief={isBrief || undefined}>
      <h3>What it can stand</h3>
      <p className="label">
        The line <i className="line" /> is the water{hasLoads && <>, the dot <i className="dot" /> what its body has taken up</>}.{!isBrief && hasBest(limits) && ` ${BEST}`}
      </p>
      {limits.map((limit) => (
        <button key={limit.name} className="limit" data-to={limit.reading} data-past={isPast(limit) || isHarming(limit) || undefined} {...(isBrief && { title: sayLimit(limit) })} onClick={() => onGo(limit.reading)}>
          <span>{limit.name}</span>
          <Range limit={limit} scale={scaleOf([limit])} width={isBrief ? 96 : 232} height={22} />
          <b className="figure">
            {limit.says(limit.stands)}
            <span className="label"> {limit.unit}</span>
          </b>
          {!isBrief && <span className="label">{sayLimit(limit)}</span>}
        </button>
      ))}
    </div>
  );
}

const FACE = 30;
/** Pixels across for the scale several species share. */
const SHARED = 300;

/** The limits of a reading everyone here has, one to a species: the one that harms, of two. */
export const reachesOf = (reading: ReadingId, tank: LabTank): { species: Species; limit: Limit }[] =>
  speciesHeld(tank).flatMap(({ species }) => {
    const limits = limitsOf(tank, species).filter((limit) => limit.reading === reading);
    const limit = limits.find(isEdged) ?? limits[0];
    return limit ? [{ species, limit }] : [];
  });

/** Whom a reading reaches: every species here on one scale, the water one line across them all, or the light a line to each. */
export function Reaches({ reading, tank, onGo }: { reading: ReadingId; tank: LabTank; onGo: (place: Place) => void }): ReactElement | null {
  const rows = reachesOf(reading, tank);
  if (rows.length === 0) return null;
  const scale = sharedScale(rows.map(({ limit }) => limit));
  const [least, most] = scale;
  const { stands, carried } = rows[0]!.limit;
  const at = (stands - least) / (most - least || 1);
  const isShared = rows.every(({ limit }) => limit.stands === stands);
  return (
    <div className="reaches">
      <h3>What it reaches</h3>
      <p className="label">
        {carried === undefined ? (
          `${isShared ? 'The line is where the water stands.' : 'Each line is what reaches the top of one.'} Harm begins where the red does.${hasBest(rows.map(({ limit }) => limit)) ? ` ${BEST}` : ''}`
        ) : (
          <>
            Harm follows what a body has taken up <i className="dot" />, which trails the water <i className="line" />.
          </>
        )}
      </p>
      <div className="reached">
        {rows.map(({ species, limit }) => (
          <button key={species} className="limit" data-to={species} data-past={isHarming(limit) || undefined} onClick={() => onGo(species)}>
            <Portrait species={species} width={Math.min(FACE, 22 * proportion(species))} height={22} />
            <span>{capital(drawingOf(species).many)}</span>
            <Range limit={limit} scale={scale} width={SHARED} height={24} isShared={isShared} />
            <span className="label">{sayLimit(limit)}</span>
          </button>
        ))}
        {isShared && <i className="stands-at" data-past={rows.some(({ limit }) => isPast(limit)) || undefined} style={{ ['--at' as string]: at }} />}
      </div>
    </div>
  );
}
