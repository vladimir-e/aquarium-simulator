import { SAMPLE_HOUR, emptyHistory, openKeeper, sampleInto, tally, type Run, type RunLength, type RunOptions } from '../../keeper/index.js';
import { passHour, type PassedHour } from '../../readings/index.js';
import { DAY } from '../figures.js';
import { SAMPLE_EVERY } from './sampling.js';

/** `runForward` with the lab's own samples, and with each hour it passes told in full: what moved in it, and not only the tank it left. */
export function passForward(start: Run['state'], { keeper, config, observe, ...length }: RunLength & Pick<RunOptions, 'keeper' | 'config' | 'observe'>, onHour: (passed: PassedHour) => void): Run {
  const end = length.days === undefined ? length.untilTick : start.tick + length.days * DAY;
  const history = emptyHistory();
  const tend = openKeeper(start, keeper, config, (mark, refused) => {
    (refused ? history.refusals : history.chores).push(mark);
  });
  let state = start;
  while (state.tick < end) {
    const passed = passHour(state, config, tend);
    state = passed.after;
    onHour(passed);
    observe?.(state);
    if (state.tick % SAMPLE_EVERY === SAMPLE_HOUR % SAMPLE_EVERY) sampleInto(history, state, config);
  }
  history.tallies = tally(state.logs.slice(start.logs.length), state.tick - start.tick);
  return { state, history };
}
