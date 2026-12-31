import { getHourOfDay } from '../../index.js';
import type { ReadingId } from '../../readings/index.js';
import { GAUGES, gaugeOf, inSentence, say, sayWithUnit } from '../bands/gauges.js';
import type { Forecast } from '../hands/forecast.js';
import { HANDS, reached, titleOf } from '../hands/index.js';
import { outcome } from '../hands/verdict.js';
import type { HandId, LabTank, Reach } from '../terms.js';
import { WORDS } from './words.js';

/** Acts a section has room for. */
const ROOM = 3;

/** Something to do about a reading, as it opens on this tank. */
export interface Remedy {
  hand: HandId;
  reach: Reach;
  title: string;
  /** What the hand is about, where laying it on as it opens would change nothing. */
  stands: string | null;
}

/** The hands that move a reading and have something to do here, those that would change something first. */
export function remediesFor(reading: ReadingId, { state, keeper }: Pick<LabTank, 'state' | 'keeper'>): Remedy[] {
  const all = WORDS[reading].acts.flatMap((hand): Remedy[] => {
    const settings = HANDS[hand].start(state, keeper);
    if (typeof settings === 'string') return [];
    const reach = { hand, settings };
    const { name, stands } = HANDS[hand];
    const asIs = stands && reached(state, reach) === state ? stands(state) : null;
    return [{ hand, reach, title: asIs ? name : titleOf(reach, state), stands: asIs && `Now ${asIs}. Try it another way.` }];
  });
  return [...all.filter(({ stands }) => !stands), ...all.filter(({ stands }) => stands)].slice(0, ROOM);
}

/** The two days ahead with an act and without it: null where they could not be run, and nothing at all where they have not been yet. */
export interface Tried {
  left: Forecast | null | undefined;
  done: Forecast | null | undefined;
}

/** How many there will be, without trying any. */
export const countOfRemedies = (reading: ReadingId, { state, keeper }: Pick<LabTank, 'state' | 'keeper'>): number =>
  Math.min(ROOM, WORDS[reading].acts.filter((hand) => typeof HANDS[hand].start(state, keeper) !== 'string').length);

/** What an act does to a reading: at once, and over the two days after it. */
export function resultOf(reading: ReadingId, { reach, stands }: Remedy, { state }: Pick<LabTank, 'state'>, { left, done }: Tried, isRunning: boolean): string {
  if (stands) return stands;
  if (isRunning) return 'Pause to see what it does.';
  const gauge = gaugeOf(reading);
  const [before, after] = [GAUGES[gauge].read(state), GAUGES[gauge].read(reached(state, reach))];
  const atOnce = say(gauge, before) === say(gauge, after) ? null : `${say(gauge, before)} to ${sayWithUnit(gauge, after)} at once.`;
  if (left === null || done === null) return atOnce ?? 'The two days ahead did not run.';
  if (!left || !done) return atOnce ?? 'Trying it two days ahead…';
  const [otherwise, end] = [left, done].map((run) => run[gauge].at(-1)) as [number | null, number | null];
  const later = say(gauge, end) === say(gauge, otherwise) ? outcome(gauge, left[gauge], done[gauge], getHourOfDay(state)) : `In two days ${sayWithUnit(gauge, end)}, not ${say(gauge, otherwise)}.`;
  return later === `It makes no difference to ${inSentence(gauge)}.` ? 'No difference within two days.' : [atOnce, later].filter(Boolean).join(' ');
}
